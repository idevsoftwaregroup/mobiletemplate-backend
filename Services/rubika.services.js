import "dotenv/config";

import { readFile, stat } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";

const API_BASE_URL = "https://botapi.rubika.ir/v3";

export function getRubikaConfig() {
  return {
    token: process.env.RUBIKA_BOT_TOKEN?.trim(),
    adminChatId: process.env.RUBIKA_ADMIN_CHAT_ID?.trim(),
    adminUserId: process.env.RUBIKA_ADMIN_USER_ID?.trim(),
  };
}

export async function rubikaRequest(method, payload = {}) {
  const { token } = getRubikaConfig();

  if (!token) {
    throw new Error("RUBIKA_BOT_TOKEN is not configured");
  }

  const response = await fetch(`${API_BASE_URL}/${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  const result = await response.json().catch(() => null);

  // Rubika may return HTTP 200 for API-level failures; always check status.
  if (!response.ok || !result || result.status !== "OK") {
    const detail =
      result?.status_det ||
      result?.message ||
      `HTTP ${response.status}`;
    throw new Error(`Rubika ${method} failed: ${detail}`);
  }

  return result.data ?? {};
}

function formatAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString("fa-IR") : "0";
}

function buildOrderMessage(order) {
  const payment = order.payments?.[0];
  const customerName = [
    order.customerFirstName || order.user?.firstName,
    order.customerLastName || order.user?.lastName,
  ]
    .filter(Boolean)
    .join(" ");

  const items = (order.items || []).map((item, index) => {
    const name = item.product?.name || "محصول";
    return `${index + 1}. ${name} | تعداد: ${item.quantity}`;
  });

  return [
    "🛎 سفارش جدید برای بررسی",
    "",
    `شماره سفارش: ${order.id}`,
    `مشتری: ${customerName || "نامشخص"}`,
    `شماره تماس: ${order.customerPhone || "ثبت نشده"}`,
    `ایمیل: ${order.user?.email || "ثبت نشده"}`,
    `آدرس: ${order.shippingAddress || "ثبت نشده"}`,
    `کد پستی: ${order.postalCode || "ثبت نشده"}`,
    `مبلغ: ${formatAmount(order.totalAmount)} تومان`,
    `کد پیگیری: ${payment?.trackingCode || "ثبت نشده"}`,
    `توضیحات مشتری: ${order.customerNote || "ندارد"}`,
    "",
    "اقلام سفارش:",
    ...(items.length ? items : ["موردی ثبت نشده"]),
    "",
    `رسید پرداخت: ${payment?.receiptImage ? "تصویر رسید پیوست می‌شود." : "بارگذاری نشده"}`,
  ].join("\n");
}

function buildOrderKeypad(paymentId) {
  return {
    rows: [
      {
        buttons: [
          {
            button_text: "✅ تأیید پرداخت",
            id: `mt_approve_${paymentId}`,
            type: "Simple",
          },
          {
            button_text: "❌ رد پرداخت",
            id: `mt_reject_${paymentId}`,
            type: "Simple",
          },
        ],
      },
      {
        buttons: [
          {
            button_text: "✍️ ارسال پیام به مشتری",
            id: `mt_note_${paymentId}`,
            type: "Simple",
          },
          {
            button_text: "🔄 درخواست اصلاح رسید",
            id: `mt_correction_${paymentId}`,
            type: "Simple",
          },
        ],
      },
    ],
  };
}

async function uploadReceipt(filePath, fileName, mimeType) {
  const fileInfo = await stat(filePath);
  if (!fileInfo.isFile() || fileInfo.size <= 0 || fileInfo.size > 10 * 1024 * 1024) {
    throw new Error("Receipt must be a non-empty file smaller than 10 MB");
  }

  // Step 1: ask Rubika for a temporary upload URL.
  const uploadData = await rubikaRequest("requestSendFile", {
    type: "Image",
  });

  if (!uploadData.upload_url) {
    throw new Error("Rubika did not return an upload URL");
  }

  // Step 2: multipart upload to the temporary URL.
  const buffer = await readFile(filePath);
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mimeType }), fileName);

  const uploadResponse = await fetch(uploadData.upload_url, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const uploadResult = await uploadResponse.json().catch(() => null);

  if (!uploadResponse.ok || uploadResult?.status !== "OK") {
    throw new Error(
      `Rubika receipt upload failed: ${uploadResult?.status_det || uploadResponse.status}`,
    );
  }

  const fileId = uploadResult?.data?.file_id || uploadResult?.file_id;
  if (!fileId) {
    throw new Error("Rubika receipt upload did not return file_id");
  }

  return fileId;
}

async function sendReceiptToAdmin(receiptImage, caption) {
  const { adminChatId } = getRubikaConfig();

  const fileName = String(receiptImage).split(/[\\/]/).pop();
  if (!fileName || fileName === "." || fileName === "..") {
    throw new Error("Invalid receipt file name");
  }

  const uploadRoot = resolve(process.cwd(), "uploads", "receipts");
  const filePath = resolve(join(uploadRoot, basename(fileName)));

  if (!filePath.startsWith(uploadRoot + sep)) {
    throw new Error("Receipt path is outside the upload directory");
  }

  const extension = extname(fileName).toLowerCase();
  const mimeType =
    extension === ".png"
      ? "image/png"
      : extension === ".jpg" || extension === ".jpeg"
        ? "image/jpeg"
        : null;

  if (!mimeType) {
    throw new Error("Unsupported receipt file type");
  }

  const fileId = await uploadReceipt(filePath, fileName, mimeType);

  // Step 3: send the uploaded file_id to the admin chat.
  await rubikaRequest("sendFile", {
    chat_id: adminChatId,
    file_id: fileId,
    type: "Image",
    text: caption,
  });
}

export async function sendAdminOrderNotification(order) {
  const { adminChatId } = getRubikaConfig();

  if (!adminChatId) {
    throw new Error("RUBIKA_ADMIN_CHAT_ID is not configured");
  }

  const payment = order.payments?.[0];
  if (!payment) {
    throw new Error("Order has no payment record");
  }

  await rubikaRequest("sendMessage", {
    chat_id: adminChatId,
    text: buildOrderMessage(order),
    inline_keypad: buildOrderKeypad(payment.id),
  });

  if (payment.receiptImage) {
    try {
      await sendReceiptToAdmin(
        payment.receiptImage,
        `رسید پرداخت سفارش ${order.id}`,
      );
    } catch (error) {
      console.error("RUBIKA RECEIPT DELIVERY ERROR:", error);
      await rubikaRequest("sendMessage", {
        chat_id: adminChatId,
        text: [
          "⚠️ ارسال تصویر رسید به روبیکا ناموفق بود.",
          `سفارش: ${order.id}`,
          "فایل در پوشه uploads/receipts در Backend باقی مانده است.",
          `جزئیات: ${error.message}`,
        ].join("\n"),
      });
    }
  }
}

export async function sendRubikaText(chatId, text) {
  return rubikaRequest("sendMessage", {
    chat_id: chatId,
    text,
  });
}
