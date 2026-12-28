import prisma from "../Database/prisma.js";

const REVIEWABLE_PAYMENT_STATUSES = [
  "PENDING",
  "UNPAID",
  "NEEDS_CORRECTION",
];

const SESSION_TTL_MS = 20 * 60 * 1000;

export async function beginRubikaAdminSession({ chatId, paymentId, action }) {
  if (!chatId || !paymentId || !["ADMIN_NOTE", "REQUEST_CORRECTION"].includes(action)) {
    throw new Error("Invalid Rubika admin session");
  }

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: { id: true },
  });

  if (!payment) {
    throw new Error("Payment not found");
  }

  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.rubikaBotSession.upsert({
    where: { chatId },
    create: { chatId, paymentId, action, expiresAt },
    update: { paymentId, action, expiresAt },
  });
}

export async function cancelRubikaAdminSession(chatId) {
  await prisma.rubikaBotSession.deleteMany({
    where: { chatId },
  });
}

export async function completeRubikaAdminSession({
  chatId,
  senderId,
  message,
}) {
  const session = await prisma.rubikaBotSession.findUnique({
    where: { chatId },
  });

  if (!session) {
    return { handled: false };
  }

  if (session.expiresAt.getTime() < Date.now()) {
    await cancelRubikaAdminSession(chatId);
    return { handled: true, expired: true };
  }

  const adminNote = String(message || "").trim();

  if (!adminNote) {
    throw new Error("Admin message cannot be empty");
  }

  if (adminNote.length > 2000) {
    throw new Error("Admin message must be 2000 characters or fewer");
  }

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: session.paymentId },
      include: { order: true },
    });

    if (!payment) {
      throw new Error("Payment not found");
    }

    const isCorrection = session.action === "REQUEST_CORRECTION";

    if (
      isCorrection &&
      !REVIEWABLE_PAYMENT_STATUSES.includes(payment.status)
    ) {
      throw new Error("This payment has already been reviewed");
    }

    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        adminNote,
        reviewedAt: new Date(),
        reviewedBy: `rubika:${senderId}`,
        ...(isCorrection ? { status: "NEEDS_CORRECTION" } : {}),
      },
    });

    if (isCorrection) {
      await tx.order.update({
        where: { id: payment.orderId },
        data: {
          paymentStatus: "NEEDS_CORRECTION",
          status: "PENDING",
        },
      });
    }

    await tx.rubikaBotSession.deleteMany({
      where: { chatId },
    });

    return updatedPayment;
  });

  return { handled: true, payment: result, correctionRequested: session.action === "REQUEST_CORRECTION" };
}

export async function applyRubikaPaymentDecision({
  paymentId,
  decision,
  senderId,
}) {
  const transitions = {
    APPROVE: { paymentStatus: "PAID", orderStatus: "CONFIRMED" },
    REJECT: { paymentStatus: "FAILED", orderStatus: "CANCELLED" },
  };

  const transition = transitions[decision];

  if (!transition) {
    throw new Error("Unsupported payment decision");
  }

  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: { id: true, orderId: true, status: true },
    });

    if (!payment) {
      throw new Error("Payment not found");
    }

    const updated = await tx.payment.updateMany({
      where: {
        id: paymentId,
        status: { in: REVIEWABLE_PAYMENT_STATUSES },
      },
      data: {
        status: transition.paymentStatus,
        reviewedAt: new Date(),
        reviewedBy: `rubika:${senderId}`,
      },
    });

    if (updated.count !== 1) {
      throw new Error("This payment has already been reviewed");
    }

    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        paymentStatus: transition.paymentStatus,
        status: transition.orderStatus,
      },
    });

    return tx.payment.findUnique({
      where: { id: paymentId },
    });
  });
}
