import prisma from "../Database/prisma.js";

export const getDashboardStats = async () => {
  const [users, products, orders, pendingPayments, revenue] = await Promise.all([
    prisma.user.count(),
    prisma.product.count(),
    prisma.order.count(),
    prisma.payment.count({
      where: {
        status: { in: ["PENDING", "NEEDS_CORRECTION"] },
      },
    }),
    prisma.payment.aggregate({
      _sum: { amount: true },
      where: { status: "PAID" },
    }),
  ]);

  return {
    users,
    products,
    orders,
    pendingPayments,
    revenue: revenue._sum.amount || 0,
  };
};

export const getRecentOrders = async () => {
  return prisma.order.findMany({
    take: 10,
    orderBy: { createdAt: "desc" },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          avatarUrl: true,
        },
      },
      items: {
        include: {
          product: true,
        },
      },
      payments: true,
    },
  });
};

export const getPendingPayments = async () => {
  return prisma.payment.findMany({
    where: {
      status: { in: ["PENDING", "NEEDS_CORRECTION"] },
    },
    orderBy: { createdAt: "desc" },
    include: {
      order: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
          items: {
            include: { product: true },
          },
        },
      },
    },
  });
};
