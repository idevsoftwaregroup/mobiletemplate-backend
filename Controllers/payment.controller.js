import {
  getPayments,
  updatePaymentStatus,
} from "../Services/payment.services.js";

export const getPaymentsController = async (req, res) => {
  try {
    const isAdmin = req.user?.role === "admin";
    const payments = await getPayments({
      userId: req.user.id,
      isAdmin,
    });

    return res.json(payments);
  } catch (error) {
    console.error("GET PAYMENTS ERROR:", error);
    return res.status(500).json({ message: "Failed to fetch payments" });
  }
};

export const updatePaymentStatusController = async (req, res) => {
  try {
    const { status, adminNote } = req.body || {};

    if (!status) {
      return res.status(400).json({ message: "Payment status is required" });
    }

    const payment = await updatePaymentStatus(
      req.params.id,
      status,
      req.user.id,
      adminNote,
    );

    return res.json(payment);
  } catch (error) {
    console.error("UPDATE PAYMENT STATUS ERROR:", error);
    return res.status(400).json({
      message: error.message || "Failed to update payment status",
    });
  }
};
