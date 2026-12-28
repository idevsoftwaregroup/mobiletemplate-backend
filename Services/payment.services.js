import prisma from "../Database/prisma.js";

const paymentInclude = {
  order: {
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          role: true,
        },
      },
      items: {
        include: {
          product: true,
        },
      },
    },
  },
};

export const getPayments = async ({ userId, isAdmin = false } = {}) => {
  if (!isAdmin && !userId) {
    throw new Error("User ID is required");
  }

  return prisma.payment.findMany({
    where: isAdmin ? undefined : { order: { userId } },
    include: paymentInclude,
    orderBy: { createdAt: "desc" },
  });
};

export const updatePaymentStatus = async (
  id,
  status,
  reviewedBy,
  adminNote,
) => {
  const allowedStatuses = [
    "UNPAID",
    "PENDING",
    "PAID",
    "FAILED",
    "REFUNDED",
    "NEEDS_CORRECTION",
  ];

  const normalizedStatus = String(status || "").toUpperCase();

  if (!allowedStatuses.includes(normalizedStatus)) {
    throw new Error("Invalid payment status");
  }

  if (adminNote !== undefined && (typeof adminNote !== "string" || adminNote.length > 2000)) {
    throw new Error("Admin note must be a string of 2000 characters or fewer");
  }

  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id },
      select: { id: true, orderId: true },
    });

    if (!payment) {
      throw new Error("Payment not found");
    }

    const updatedPayment = await tx.payment.update({
      where: { id },
      data: {
        status: normalizedStatus,
        reviewedAt: new Date(),
        reviewedBy: reviewedBy || null,
        ...(adminNote !== undefined ? { adminNote: adminNote.trim() || null } : {}),
      },
    });

    const orderStatus =
      normalizedStatus === "PAID"
        ? "CONFIRMED"
        : normalizedStatus === "FAILED"
          ? "CANCELLED"
          : normalizedStatus === "NEEDS_CORRECTION"
            ? "PENDING"
            : undefined;

    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        paymentStatus: normalizedStatus,
        ...(orderStatus ? { status: orderStatus } : {}),
      },
    });

    return updatedPayment;
  });
};
