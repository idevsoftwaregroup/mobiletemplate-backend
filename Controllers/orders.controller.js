import {
  createOrder,
  getAllOrders,
  getOrdersByUserId,
  getOrderById,
  updateOrderStatus,
  getRecentOrders,
} from "../Services/orders.services.js";

const isAdmin = (user) => user?.role === "admin";

export const createOrderController = async (req, res) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }

    let items;
    try {
      items = JSON.parse(req.body?.items || "[]");
    } catch {
      return res.status(400).json({ message: "Invalid order items" });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        message: "Order must contain at least one item",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        message: "Payment receipt image is required",
      });
    }

    const order = await createOrder({
      userId,
      items,
      customerFirstName: req.body?.firstName,
      customerLastName: req.body?.lastName,
      customerPhone: req.body?.phone,
      shippingAddress: req.body?.address,
      postalCode: req.body?.postalCode,
      customerNote: req.body?.description,
      trackingCode: req.body?.trackingCode,
      receiptImage: req.file ? `/uploads/receipts/${req.file.filename}` : null,
    });

    return res.status(201).json(order);
  } catch (error) {
    console.error("CREATE ORDER ERROR:", error);
    return res.status(400).json({
      message: error.message || "Failed to create order",
    });
  }
};

export const getOrdersController = async (req, res) => {
  try {
    const orders = isAdmin(req.user)
      ? await getAllOrders()
      : await getOrdersByUserId(req.user.id);

    return res.json(orders);
  } catch (error) {
    console.error("GET ORDERS ERROR:", error);
    return res.status(500).json({ message: "Failed to fetch orders" });
  }
};

export const getOrderByIdController = async (req, res) => {
  try {
    const order = await getOrderById(req.params.id);

    // Return 404 for another user's order so its existence is not disclosed.
    if (!order || (!isAdmin(req.user) && order.userId !== req.user.id)) {
      return res.status(404).json({ message: "Order not found" });
    }

    return res.json(order);
  } catch (error) {
    console.error("GET ORDER ERROR:", error);
    return res.status(500).json({ message: "Failed to fetch order" });
  }
};

export const updateOrderStatusController = async (req, res) => {
  try {
    const { status } = req.body || {};

    if (!status) {
      return res.status(400).json({ message: "Order status is required" });
    }

    const order = await updateOrderStatus(req.params.id, status);
    return res.json(order);
  } catch (error) {
    console.error("UPDATE ORDER STATUS ERROR:", error);
    return res.status(400).json({
      message: error.message || "Failed to update order status",
    });
  }
};

export const getRecentOrdersController = async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 100;
    const orders = await getRecentOrders(limit);
    return res.json(orders);
  } catch (error) {
    console.error("GET RECENT ORDERS ERROR:", error);
    return res.status(500).json({ message: "Failed to fetch recent orders" });
  }
};
