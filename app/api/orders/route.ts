import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin, getCurrentCustomer } from "@/lib/auth";
import { getClientIp, checkOrderRateLimit } from "@/lib/rateLimit";
import { runIdempotent } from "@/lib/idempotency";
import {
  sanitizeText,
  sanitizeEmail,
  sanitizePhone,
  sanitizeNumber,
} from "@/lib/security";

class OrderValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function GET(request: Request) {
  try {
    const admin = await getCurrentAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const orderStatus = searchParams.get("orderStatus");
    const paymentStatus = searchParams.get("paymentStatus");
    const search = searchParams.get("search");

    const where: Record<string, unknown> = {};

    if (orderStatus && orderStatus !== "ALL") {
      where.orderStatus = sanitizeText(orderStatus, 30);
    }

    if (paymentStatus && paymentStatus !== "ALL") {
      where.paymentStatus = sanitizeText(paymentStatus, 30);
    }

    if (search && search.trim()) {
      const cleanSearch = sanitizeText(search, 50);
      where.OR = [
        { invoiceNumber: { contains: cleanSearch } },
        { customerName: { contains: cleanSearch } },
        { customerPhone: { contains: cleanSearch } },
        { customerEmail: { contains: cleanSearch } },
      ];
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        items: {
          include: {
            product: true,
            variant: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(orders);
  } catch (error) {
    console.error("Error fetching orders:", error);
    return NextResponse.json(
      { error: "Gagal mengambil daftar pesanan" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);

    // 1. Anti-Inventory Depletion Rate Limiting
    const rateLimit = checkOrderRateLimit(ip);
    if (!rateLimit.allowed) {
      const waitSeconds = Math.ceil((rateLimit.resetAt - Date.now()) / 1000);
      return NextResponse.json(
        {
          error: `Terlalu banyak pesanan dibuat dalam waktu singkat. Mohon tunggu ${waitSeconds} detik.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const {
      customerName,
      customerEmail,
      customerPhone,
      customerAddress,
      paymentMethod,
      paymentChannel,
      notes,
      items,
      redeemPoints,
      idempotencyKey: bodyIdempotencyKey,
    } = body;

    // 2. Strict Input Sanitization (Defense against Stored XSS)
    const cleanName = sanitizeText(customerName, 80);
    const cleanEmail = sanitizeEmail(customerEmail);
    const cleanPhone = sanitizePhone(customerPhone);
    const cleanAddress = sanitizeText(customerAddress, 250);
    const cleanNotes = sanitizeText(notes, 300);
    const cleanPaymentMethod = sanitizeText(paymentMethod, 30);
    const cleanPaymentChannel = sanitizeText(paymentChannel || paymentMethod, 30);

    if (
      !cleanName ||
      !cleanPhone ||
      !cleanAddress ||
      !cleanPaymentMethod ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      return NextResponse.json(
        { error: "Semua data pelanggan dan item pesanan wajib diisi dengan benar." },
        { status: 400 }
      );
    }

    // Limit maximum items per order to prevent resource exhaustion
    if (items.length > 30) {
      return NextResponse.json(
        { error: "Jumlah item dalam satu pesanan maksimal 30 varian." },
        { status: 400 }
      );
    }

    // Identify customer session if logged in
    const customer = await getCurrentCustomer();

    // Build idempotency key: prefer explicit client key/header, fallback to deterministic payload fingerprint
    const headerKey = request.headers.get("idempotency-key");
    const rawIdempotencyKey = sanitizeText(headerKey || bodyIdempotencyKey || "", 120);
    const fallbackFingerprint = `fp:${customer?.id ?? cleanPhone}:${cleanPaymentMethod}:${JSON.stringify(items)}`;
    const idempotencyKey = rawIdempotencyKey
      ? `key:${customer?.id ?? ip}:${rawIdempotencyKey}`
      : fallbackFingerprint;
    const ttlMs = rawIdempotencyKey ? 5 * 60 * 1000 : 15 * 1000;

    const result = await runIdempotent<unknown>(idempotencyKey, ttlMs, async () => {
      try {
        const order = await prisma.$transaction(async (tx) => {
          // Generate Invoice Number
          const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
          const randomSuffix = Math.floor(1000 + Math.random() * 9000);
          const invoiceNumber = `INV-${dateStr}-${randomSuffix}`;

          let totalAmount = 0;
          const orderItemsData: Array<{
            productId: number;
            variantId: number | null;
            selectedSize: string | null;
            quantity: number;
            price: number;
            subtotal: number;
          }> = [];

          for (const item of items) {
            const productId = parseInt(item.productId, 10);
            const quantity = Math.min(50, Math.max(1, parseInt(item.quantity, 10) || 1));

            if (isNaN(productId)) {
              throw new OrderValidationError("ID produk tidak valid", 400);
            }

            const product = await tx.product.findUnique({
              where: { id: productId },
              include: { variants: true },
            });

            if (!product) {
              throw new OrderValidationError(`Produk ID #${item.productId} tidak ditemukan`, 404);
            }

            let unitPrice = Number(product.price);
            let selectedSize: string | null = null;
            let variantId: number | null = null;

            if (product.hasVariants && item.variantId) {
              const vId = parseInt(item.variantId, 10);
              const variant = product.variants.find(
                (v: { id: number; size: string; stock: number; price: unknown }) => v.id === vId
              );
              if (!variant) {
                throw new OrderValidationError(
                  `Varian ukuran tidak ditemukan untuk produk ${product.name}`,
                  400
                );
              }

              if (variant.stock < quantity) {
                throw new OrderValidationError(
                  `Stok untuk ukuran ${variant.size} produk ${product.name} tidak mencukupi (tersisa: ${variant.stock})`,
                  400
                );
              }

              unitPrice = Number(variant.price);
              selectedSize = variant.size;
              variantId = variant.id;

              await tx.productVariant.update({
                where: { id: variant.id },
                data: { stock: { decrement: quantity } },
              });

              await tx.product.update({
                where: { id: product.id },
                data: { stock: { decrement: quantity } },
              });
            } else {
              if (product.stock < quantity) {
                throw new OrderValidationError(
                  `Stok produk ${product.name} tidak mencukupi (tersisa: ${product.stock})`,
                  400
                );
              }

              await tx.product.update({
                where: { id: product.id },
                data: { stock: { decrement: quantity } },
              });
            }

            const subtotal = unitPrice * quantity;
            totalAmount += subtotal;

            orderItemsData.push({
              productId: product.id,
              variantId,
              selectedSize,
              quantity,
              price: unitPrice,
              subtotal,
            });
          }

          // Process Loyalty Points & Discounts
          let discountAmount = 0;
          let pointsRedeemed = 0;
          const cleanPhoneDigits = cleanPhone.replace(/[^0-9]/g, "");

          const loyaltyMember = await tx.customerLoyalty.findFirst({
            where: {
              OR: [{ phone: cleanPhoneDigits }, { phone: cleanPhone }],
            },
          });

          const parsedRedeemPoints = sanitizeNumber(redeemPoints, 0, 1000000, 0);

          if (parsedRedeemPoints > 0 && loyaltyMember && loyaltyMember.points > 0) {
            const maxAllowedDiscount = Math.floor(totalAmount * 0.5);
            const requestedDiscount = Math.min(parsedRedeemPoints * 100, loyaltyMember.points * 100);
            discountAmount = Math.min(requestedDiscount, maxAllowedDiscount);
            pointsRedeemed = Math.floor(discountAmount / 100);

            if (pointsRedeemed > 0) {
              await tx.customerLoyalty.update({
                where: { id: loyaltyMember.id },
                data: {
                  points: { decrement: pointsRedeemed },
                  history: {
                    create: {
                      points: -pointsRedeemed,
                      type: "REDEEM",
                      description: `Tukar ${pointsRedeemed} poin diskon pada pesanan ${invoiceNumber}`,
                    },
                  },
                },
              });
            }
          }

          const finalTotalAmount = Math.max(0, totalAmount - discountAmount);
          const pointsEarned = Math.floor(finalTotalAmount / 1000);

          if (pointsEarned > 0) {
            if (loyaltyMember) {
              const newTotalSpent = Number(loyaltyMember.totalSpent) + finalTotalAmount;
              let newTier = loyaltyMember.tier;
              if (newTotalSpent >= 1500000) newTier = "PLATINUM";
              else if (newTotalSpent >= 500000) newTier = "GOLD";

              await tx.customerLoyalty.update({
                where: { id: loyaltyMember.id },
                data: {
                  points: { increment: pointsEarned },
                  totalSpent: newTotalSpent,
                  tier: newTier,
                  name: cleanName,
                  history: {
                    create: {
                      points: pointsEarned,
                      type: "EARN",
                      description: `Poin dari transaksi pesanan ${invoiceNumber}`,
                    },
                  },
                },
              });
            } else {
              await tx.customerLoyalty.create({
                data: {
                  phone: cleanPhoneDigits,
                  name: cleanName,
                  email: cleanEmail,
                  points: pointsEarned,
                  tier: "SILVER",
                  totalSpent: finalTotalAmount,
                  history: {
                    create: {
                      points: pointsEarned,
                      type: "EARN",
                      description: `Poin transaksi pertama pada pesanan ${invoiceNumber}`,
                    },
                  },
                },
              });
            }
          }

          return await tx.order.create({
            data: {
              invoiceNumber,
              userId: customer ? customer.id : null,
              customerName: cleanName,
              customerEmail: cleanEmail || "",
              customerPhone: cleanPhone,
              customerAddress: cleanAddress,
              paymentMethod: cleanPaymentMethod,
              paymentChannel: cleanPaymentChannel,
              paymentStatus: "PENDING",
              orderStatus: "PENDING",
              totalAmount: finalTotalAmount,
              discountAmount,
              pointsEarned,
              pointsRedeemed,
              notes: cleanNotes || null,
              items: {
                create: orderItemsData,
              },
            },
            include: {
              items: {
                include: {
                  product: true,
                  variant: true,
                },
              },
            },
          });
        });

        return { status: 201, body: order };
      } catch (err) {
        if (err instanceof OrderValidationError) {
          return { status: err.status, body: { error: err.message } };
        }
        throw err;
      }
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Error creating order:", error);
    return NextResponse.json(
      { error: "Gagal memproses pesanan" },
      { status: 500 }
    );
  }
}
