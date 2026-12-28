import prisma from "../Database/prisma.js";

const orderInclude = {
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
  payments: true,
};

export const createOrder = async (data) => {
  if (!data?.userId) {
    throw new Error("User is not authenticated");
  }

  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Order must contain at least one item");
  }

  const productIds = [...new Set(data.items.map((item) => item.productId))];

  const products = await prisma.product.findMany({
    where: {
      id: { in: productIds },
      status: "active",
    },
  });

  if (products.length !== productIds.length) {
    throw new Error("One or more products are invalid or unavailable");
  }

  const productMap = new Map(products.map((product) => [product.id, product]));

  const orderItems = data.items.map((item) => {
    const product = productMap.get(item.productId);
    const quantity = Number(item.quantity);

    if (!product) {
      throw new Error("Product not found");
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Invalid quantity for product: ${product.name}`);
    }

    if (quantity > product.stock) {
      throw new Error(`Insufficient stock for product: ${product.name}`);
    }

    return {
      productId: product.id,
      quantity,
      price: product.price,
    };
  });

  // The server calculates the total. Never trust a client-supplied total.
  const totalAmount = orderItems.reduce(
    (total, item) => total + Number(item.price) * item.quantity,
    0,
  );

  const paymentStatus = data.receiptImage ? "PENDING" : "UNPAID";

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        userId: data.userId,
        totalAmount,
        status: "PENDING",
        paymentStatus,
        customerFirstName: data.customerFirstName || null,
        customerLastName: data.customerLastName || null,
        customerPhone: data.customerPhone || null,
        shippingAddress: data.shippingAddress || null,
        postalCode: data.postalCode || null,
        customerNote: data.customerNote || null,
        items: {
          create: orderItems,
        },
        payments: {
          create: {
            amount: totalAmount,
            status: paymentStatus,
            paymentMethod: "manual",
            trackingCode: data.trackingCode || null,
            receiptImage: data.receiptImage || null,
            adminNote: null,
          },
        },
      },
      include: orderInclude,
    });

    // The outbox record is committed with the order. A temporary Rubika
    // outage therefore cannot cause a successfully created order to lose
    // its notification.
    await tx.notificationOutbox.create({
      data: {
        orderId: order.id,
        eventType: "ORDER_CREATED",
        payload: { orderId: order.id },
      },
    });

    return order;
  });
};

export const getAllOrders = async () => {
  return prisma.order.findMany({
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });
};

export const getOrdersByUserId = async (userId) => {
  if (!userId) {
    throw new Error("User ID is required");
  }

  return prisma.order.findMany({
    where: { userId },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });
};

export const getRecentOrders = async (limit = 3) => {
  return prisma.order.findMany({
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(Number(limit) || 3, 1), 100),
  });
};

export const getOrderById = async (id) => {
  return prisma.order.findUnique({
    where: { id },
    include: orderInclude,
  });
};

export const updateOrderStatus = async (id, status) => {
  const allowedStatuses = [
    "PENDING",
    "CONFIRMED",
    "PROCESSING",
    "SHIPPED",
    "DELIVERED",
    "CANCELLED",
  ];

  const normalizedStatus = String(status || "").toUpperCase();

  if (!allowedStatuses.includes(normalizedStatus)) {
    throw new Error("Invalid order status");
  }

  return prisma.order.update({
    where: { id },
    data: { status: normalizedStatus },
  });
};
