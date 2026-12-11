import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders() });
}

export async function GET(request: Request) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) {
      return NextResponse.json(
        { error: 'No token provided' },
        { status: 401, headers: corsHeaders() }
      );
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 401, headers: corsHeaders() }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const category = searchParams.get('category');
    const status = searchParams.get('status');
    // W2B-ACCOUNTS / Fix 4 — honor the `type` filter the IT Admin module
    // sends (`?type=it|software|network|security`). The Asset model has a
    // `category` column (laptop, desktop, phone, tablet, monitor, other …)
    // so we filter on it:
    //   * type=it        → the IT device categories
    //   * any other type → exact category match (free-form category string)
    // The response shape stays `{ assets, pagination }` — that is exactly what
    // the Assets module page (`data.assets || []`) and the IT Admin pages
    // (fixed in this wave) both read.
    const type = searchParams.get('type');

    const where: Record<string, unknown> = {};
    if (category) where.category = category;
    if (status) where.status = status;
    if (type === 'it') {
      where.category = { in: ['laptop', 'desktop', 'phone', 'tablet', 'monitor'] };
    } else if (type) {
      where.category = type;
    }

    const [assets, total] = await Promise.all([
      db.asset.findMany({
        where,
        include: {
          assignments: {
            where: { status: 'assigned' },
            include: {
              employee: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  employeeId: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.asset.count({ where }),
    ]);

    return NextResponse.json(
      {
        assets,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      { headers: corsHeaders() }
    );
  } catch (error) {
    console.error('Get assets error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: corsHeaders() }
    );
  }
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) {
      return NextResponse.json(
        { error: 'No token provided' },
        { status: 401, headers: corsHeaders() }
      );
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 401, headers: corsHeaders() }
      );
    }

    const body = await request.json();
    const {
      name,
      assetTag,
      category,
      brand,
      model,
      serialNumber,
      purchaseDate,
      purchaseCost,
      condition,
    } = body;

    if (!name || !assetTag || !category) {
      return NextResponse.json(
        { error: 'Missing required fields: name, assetTag, category' },
        { status: 400, headers: corsHeaders() }
      );
    }

    // Check for duplicate assetTag
    const existingAsset = await db.asset.findUnique({
      where: { assetTag },
    });

    if (existingAsset) {
      return NextResponse.json(
        { error: 'Asset tag already exists' },
        { status: 409, headers: corsHeaders() }
      );
    }

    const asset = await db.asset.create({
      data: {
        name,
        assetTag,
        category,
        brand,
        model,
        serialNumber,
        purchaseDate: purchaseDate ? new Date(purchaseDate) : null,
        purchaseCost,
        condition: condition || 'new',
        status: 'available',
      },
    });

    await db.auditLog.create({
      data: {
        userId: decoded.userId as string,
        action: 'CREATE_ASSET',
        module: 'assets',
        details: `Created asset: ${name} (${assetTag})`,
      },
    });

    return NextResponse.json(
      { asset },
      { status: 201, headers: corsHeaders() }
    );
  } catch (error) {
    console.error('Create asset error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: corsHeaders() }
    );
  }
}
