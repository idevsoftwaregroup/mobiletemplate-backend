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

export const updatePaymentStatus = async (id, status, reviewedBy) => {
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

  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id },
      include: { order: true },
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
