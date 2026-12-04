import { NextRequest, NextResponse } from "next/server";
import { pool, ensureUserImageColumn } from '@/lib/db';
import { getServerAuthenticatedUser as getAuthenticatedUser } from '@/lib/serverAuth';
import {
  FormattedUserDetails,
  FormattedPlanRecord,
  formatToNestedExpenseMap,
  calculateTotalsFromNested,
  mapRowToPlanRecord,
} from '@/lib/fertilizer/calc';

export type { FormattedUserDetails, FormattedPlanRecord };

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

let cultivationColumnTypePromise: Promise<'jsonb' | 'text'> | null = null;

/**
 * Ensures cultivation_plans exists and detects whether `cultivation` is stored as JSONB
 * (created by older Neon migrations) or TEXT so writes never fail with 22P02.
 */
async function ensureCultivationPlansSchema(): Promise<'jsonb' | 'text'> {
  if (!cultivationColumnTypePromise) {
    cultivationColumnTypePromise = (async () => {
      const colRes = await pool.query(
        `SELECT data_type
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'cultivation_plans'
           AND column_name = 'cultivation'
         LIMIT 1`
      );

      if (colRes.rows.length > 0) {
        return colRes.rows[0].data_type === 'jsonb' ? 'jsonb' : 'text';
      }

      await pool.query(`
        CREATE TABLE IF NOT EXISTS cultivation_plans (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW(),
          is_completed BOOLEAN DEFAULT FALSE,
          cultivation TEXT DEFAULT 'paddy',
          user_details JSONB,
          expense_map JSONB,
          totals JSONB
        );
      `);
      return 'text';
    })().catch((err) => {
      cultivationColumnTypePromise = null;
      throw err;
    });
  }

  return cultivationColumnTypePromise;
}

/**
 * GET /api/user
 * Returns the currently authenticated user's profile and their specific fertilizer plans.
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser || !authUser.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authentication required' },
        { status: 401 }
      );
    }

    const userId = String(authUser.id);

    // 1. Fetch user profile from users_table
    let userDetails = {
      id: userId,
      username: authUser.username || (authUser.email ? authUser.email.split('@')[0] : 'User'),
      email: authUser.email || '',
      role: authUser.role || 'Farmer',
      isactive: true,
      theme: 'dark',
      language: 'en',
      state: '',
      district: '',
      city: '',
      address: '',
      user_image: '',
      phone_nun: '',
      phone_number: '',
      createdAt: null as any,
      updatedAt: null as any,
    };

    // Ensure schema columns/tables are ready before querying concurrently
    await Promise.all([
      ensureCultivationPlansSchema(),
      ensureUserImageColumn().catch(() => {}),
    ]);

    // Fetch user profile and fertilizer plans concurrently
    const [userQueryRes, plansQueryRes] = await Promise.all([
      pool
        .query(
          `SELECT id, username, email, role, isactive, theme, language, created_at, updated_at,
                  state, district, city, address, user_image,
                  COALESCE(phone_nun, phone_number) as phone_nun,
                  COALESCE(phone_nun, phone_number) as phone_number
           FROM users_table WHERE id::text = $1`,
          [userId]
        )
        .catch((dbErr) => {
          console.warn('[UserAPI] Failed to fetch user profile from DB:', dbErr);
          return null;
        }),
      pool.query(
        'SELECT id, created_at, updated_at, is_completed, cultivation, user_details, expense_map, totals FROM cultivation_plans WHERE user_id::text = $1 ORDER BY updated_at DESC',
        [userId]
      ),
    ]);

    if (userQueryRes && userQueryRes.rows.length > 0) {
      const u = userQueryRes.rows[0];
      userDetails = {
        id: u.id,
        username: u.username || userDetails.username,
        email: u.email || userDetails.email,
        role: u.role || 'Farmer',
        isactive: u.isactive !== false,
        theme: u.theme || 'dark',
        language: u.language || 'en',
        state: u.state || '',
        district: u.district || '',
        city: u.city || '',
        address: u.address || '',
        user_image: u.user_image || '',
        phone_nun: u.phone_nun || u.phone_number || '',
        phone_number: u.phone_nun || u.phone_number || '',
        createdAt: u.created_at,
        updatedAt: u.updated_at,
      };
    }

    const userPlans: FormattedPlanRecord[] = plansQueryRes.rows.map(mapRowToPlanRecord);

    return NextResponse.json(
      {
        success: true,
        user: userDetails,
        plans: userPlans,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error('[UserAPI GET error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * POST /api/user
 * Inserts or updates a cultivation plan associated with the authenticated user.
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser || !authUser.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authentication required' },
        { status: 401 }
      );
    }

    const userId = String(authUser.id);

    let body: Record<string, any>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const {
      id,
      isCompleted = false,
      cultivation = 'paddy',
      userDetails = {},
      expenseMap = {},
      totals = {},
    } = body;

    const landSize = Number(userDetails?.landSize) || 100;
    const nestedExpenseMap = formatToNestedExpenseMap('paddy', expenseMap, landSize);
    const calculatedTotals = calculateTotalsFromNested(nestedExpenseMap, landSize);

    const finalGrandTotal =
      totals?.grandTotal && totals.grandTotal > 0 ? totals.grandTotal : calculatedTotals.grandTotal;
    const finalRevenueTotal =
      totals?.revenueTotal && totals.revenueTotal > 0 ? totals.revenueTotal : calculatedTotals.revenueTotal;
    const finalNetProfit =
      totals?.netProfit !== undefined ? totals.netProfit : finalRevenueTotal - finalGrandTotal;

    const cleanUserDetails: FormattedUserDetails = {
      name: userDetails.name || '',
      phone: userDetails.phone || '',
      landSize: Number(userDetails.landSize) || 0,
      state: userDetails.state || 'Tamil Nadu',
      district: userDetails.district || '',
      city: userDetails.city || '',
      village: userDetails.village || '',
      address: userDetails.address || '',
    };

    const planTotals = {
      grandTotal: finalGrandTotal,
      revenueTotal: finalRevenueTotal,
      netProfit: finalNetProfit,
    };

    const cultivationColType = await ensureCultivationPlansSchema();
    const cultivationName = typeof cultivation === 'string' && cultivation.trim() ? cultivation.trim() : 'paddy';
    const cultivationValue =
      cultivationColType === 'jsonb' ? JSON.stringify(cultivationName) : cultivationName;

    const incomingId = typeof id === 'string' && id.trim() !== '' ? id.trim() : null;
    const serializedUserDetails = JSON.stringify(cleanUserDetails);
    const serializedExpenseMap = JSON.stringify(nestedExpenseMap);
    const serializedTotals = JSON.stringify(planTotals);

    let row: any = null;
    if (incomingId) {
      const updateRes = await pool.query(
        `UPDATE cultivation_plans
         SET
           updated_at = NOW(),
           is_completed = $3,
           cultivation = $4,
           user_details = $5,
           expense_map = $6,
           totals = $7
         WHERE id = $1 AND user_id::text = $2
         RETURNING *;`,
        [
          incomingId,
          userId,
          Boolean(isCompleted),
          cultivationValue,
          serializedUserDetails,
          serializedExpenseMap,
          serializedTotals,
        ]
      );
      if (updateRes.rows.length > 0) {
        row = updateRes.rows[0];
      }
    }

    if (!row) {
      // Never overwrite another user's plan if incomingId collides or doesn't belong to this user;
      // allocate a fresh sequential id safely with retry on concurrent unique violation.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const insertRes = await pool.query(
            `INSERT INTO cultivation_plans (
              id, user_id, created_at, updated_at, is_completed, cultivation, user_details, expense_map, totals
            ) VALUES (
              (
                SELECT (COALESCE(MAX(CASE WHEN id ~ '^[0-9]+$' THEN id::bigint ELSE 0 END), 0) + 1)::text
                FROM cultivation_plans
              ),
              $1, NOW(), NOW(), $2, $3, $4, $5, $6
            )
            RETURNING *;`,
            [
              userId,
              Boolean(isCompleted),
              cultivationValue,
              serializedUserDetails,
              serializedExpenseMap,
              serializedTotals,
            ]
          );
          row = insertRes.rows[0];
          break;
        } catch (insertErr: any) {
          if (insertErr?.code === '23505' && attempt < 2) {
            continue;
          }
          throw insertErr;
        }
      }
    }

    const planRecord = mapRowToPlanRecord(row);

    return NextResponse.json(
      {
        success: true,
        message: incomingId && row?.id === incomingId ? 'Plan updated' : 'Plan created',
        data: planRecord,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error('[UserAPI POST error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save plan' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * DELETE /api/user?id=X
 * Deletes a plan that belongs to the authenticated user.
 */
export async function DELETE(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser || !authUser.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing plan id' }, { status: 400 });
    }

    await pool.query(
      'DELETE FROM cultivation_plans WHERE id = $1 AND user_id::text = $2',
      [id, String(authUser.id)]
    );

    return NextResponse.json(
      { success: true, message: 'Plan deleted' },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete plan' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

