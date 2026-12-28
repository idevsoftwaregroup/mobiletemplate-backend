import "dotenv/config";

import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

import prisma from "../Database/prisma.js";
import {
  getRubikaConfig,
  rubikaRequest,
  sendAdminOrderNotification,
  sendRubikaText,
} from "../Services/rubika.services.js";
import {
  applyRubikaPaymentDecision,
  beginRubikaAdminSession,
  completeRubikaAdminSession,
} from "../Services/order-review.services.js";

const POLL_INTERVAL_MS = Math.max(
  Number(process.env.RUBIKA_POLL_INTERVAL_MS) || 2000,
  1000,
);
const OUTBOX_INTERVAL_MS = 1500;
const MAX_OUTBOX_ATTEMPTS = 8;
const OFFSET_DIRECTORY = join(process.cwd(), ".rubika");
const OFFSET_FILE = join(OFFSET_DIRECTORY, "updates-offset.json");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readOffset() {
  try {
    const raw = await readFile(OFFSET_FILE, "utf8");
    const data = JSON.parse(raw);
    return typeof data.offsetId === "string" ? data.offsetId : "";
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

async function writeOffset(offsetId) {
  await mkdir(OFFSET_DIRECTORY, { recursive: true });
  const temporaryPath = OFFSET_FILE + ".tmp";
  await writeFile(
    temporaryPath,
    JSON.stringify({ offsetId, updatedAt: new Date().toISOString() }, null, 2),
    "utf8",
  );
  await rename(temporaryPath, OFFSET_FILE);
}

function extractMessage(update) {
  const payload = update?.update ?? update;
  const message =
    payload?.inline_message ??
    update?.inline_message ??
    payload?.new_message ??
    update?.new_message ??
    null;

  if (!message) return null;

  return {
    chatId: message.chat_id ?? payload?.chat_id ?? update?.chat_id ?? null,
    senderId: message.sender_id ?? payload?.sender_id ?? update?.sender_id ?? null,
    text: String(message.text ?? ""),
    buttonId: message.aux_data?.button_id ?? null,
  };
}

async function handleAdminUpdate(update) {
  const { adminChatId, adminUserId } = getRubikaConfig();
  const message = extractMessage(update);

  if (!message) return;

  // Ignore all users and chats except the configured admin private chat.
  if (
    !message.senderId ||
    message.senderId !== adminUserId ||
    !message.chatId ||
    message.chatId !== adminChatId
  ) {
    return;
  }

  if (message.buttonId) {
    const match = message.buttonId.match(
      /^mt_(approve|reject|note|correction)_([a-f0-9-]{36})$/i,
    );

    if (!match) return;

    const action = match[1].toLowerCase();
    const paymentId = match[2];

    if (action === "approve" || action === "reject") {
      const payment = await applyRubikaPaymentDecision({
        paymentId,
        decision: action === "approve" ? "APPROVE" : "REJECT",
        senderId: message.senderId,
      });

      await sendRubikaText(
        adminChatId,
        action === "approve"
          ? "✅ پرداخت سفارش " + payment.orderId + " تأیید شد و سفارش تأیید شد."
          : "❌ پرداخت سفارش " + payment.orderId + " رد شد و سفارش لغو شد.",
      );
      return;
    }

    const actionType = action === "note" ? "ADMIN_NOTE" : "REQUEST_CORRECTION";

    await beginRubikaAdminSession({
      chatId: adminChatId,
      paymentId,
      action: actionType,
    });

    await sendRubikaText(
      adminChatId,
      actionType === "ADMIN_NOTE"
        ? "✍️ پیام موردنظر برای مشتری را در همین گفتگو ارسال کن. پیام در حساب کاربری مشتری نمایش داده می‌شود."
        : "🔄 علت نیاز به اصلاح رسید را بنویس. توضیحت برای مشتری در حساب کاربری‌اش نمایش داده می‌شود.",
    );
    return;
  }

  if (message.text.trim() === "/start" || message.text.trim() === "/help") {
    await sendRubikaText(
      adminChatId,
      [
        "ربات مدیریت سفارش MobileTemplate فعال است.",
        "",
        "برای هر سفارش جدید از دکمه‌های زیر پیام استفاده کن:",
        "• تأیید یا رد پرداخت",
        "• ارسال پیام به مشتری",
        "• درخواست اصلاح رسید",
      ].join("\n"),
    );
    return;
  }

  const result = await completeRubikaAdminSession({
    chatId: adminChatId,
    senderId: message.senderId,
    message: message.text,
  });

  if (result.handled && result.expired) {
    await sendRubikaText(
      adminChatId,
      "⏱ مهلت نوشتن پیام پایان یافته است. از دکمه سفارش دوباره استفاده کن.",
    );
    return;
  }

  if (result.handled) {
    await sendRubikaText(
      adminChatId,
      result.correctionRequested
        ? "✅ درخواست اصلاح رسید ثبت شد و توضیح در حساب مشتری نمایش داده می‌شود."
        : "✅ پیام مدیر ذخیره شد و در حساب مشتری نمایش داده می‌شود.",
    );
  }
}

async function pollRubikaUpdates() {
  const { adminChatId, adminUserId, token } = getRubikaConfig();

  if (!token || !adminChatId || !adminUserId) {
    console.warn(
      "Rubika polling is disabled. Configure RUBIKA_BOT_TOKEN, RUBIKA_ADMIN_CHAT_ID and RUBIKA_ADMIN_USER_ID.",
    );
    return;
  }

  let offsetId = await readOffset();
  console.log("Rubika update polling started.");

  while (true) {
    try {
      const payload = { limit: 100 };
      if (offsetId) payload.offset_id = offsetId;

      const data = await rubikaRequest("getUpdates", payload);
      const updates = Array.isArray(data.updates) ? data.updates : [];

      for (const update of updates) {
        // Do not advance the cursor until every event in this batch is handled.
        await handleAdminUpdate(update);
      }

      if (typeof data.next_offset_id === "string" && data.next_offset_id) {
        offsetId = data.next_offset_id;
        await writeOffset(offsetId);
      }

      if (updates.length === 0) await delay(POLL_INTERVAL_MS);
    } catch (error) {
      console.error("RUBIKA POLLING ERROR:", error.message);
      await delay(5000);
    }
  }
}

async function processOneOutboxEvent() {
  const staleLockTime = new Date(Date.now() - 2 * 60 * 1000);

  // Recover an event left in PROCESSING after an unclean server shutdown.
  await prisma.notificationOutbox.updateMany({
    where: {
      status: "PROCESSING",
      lockedAt: { lt: staleLockTime },
    },
    data: {
      status: "PENDING",
      lockedAt: null,
    },
  });

  const candidate = await prisma.notificationOutbox.findFirst({
    where: {
      status: "PENDING",
      availableAt: { lte: new Date() },
    },
    orderBy: { createdAt: "asc" },
  });

  if (!candidate) return false;

  const claim = await prisma.notificationOutbox.updateMany({
    where: { id: candidate.id, status: "PENDING" },
    data: {
      status: "PROCESSING",
      lockedAt: new Date(),
      attempts: { increment: 1 },
    },
  });

  if (claim.count !== 1) return true;

  const attemptNumber = candidate.attempts + 1;

  try {
    const order = await prisma.order.findUnique({
      where: { id: candidate.orderId },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        items: { include: { product: true } },
        payments: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!order) throw new Error("Order not found: " + candidate.orderId);
    if (candidate.eventType !== "ORDER_CREATED") {
      throw new Error("Unsupported outbox event: " + candidate.eventType);
    }

    await sendAdminOrderNotification(order);

    await prisma.notificationOutbox.update({
      where: { id: candidate.id },
      data: {
        status: "SENT",
        processedAt: new Date(),
        lockedAt: null,
        lastError: null,
      },
    });
  } catch (error) {
    const failedPermanently = attemptNumber >= MAX_OUTBOX_ATTEMPTS;
    const backoffMs = Math.min(
      60_000 * 2 ** (attemptNumber - 1),
      60 * 60 * 1000,
    );

    await prisma.notificationOutbox.update({
      where: { id: candidate.id },
      data: {
        status: failedPermanently ? "FAILED" : "PENDING",
        availableAt: new Date(Date.now() + backoffMs),
        lockedAt: null,
        lastError: String(error.message || error).slice(0, 2000),
      },
    });

    console.error(
      "ORDER OUTBOX " +
        candidate.id +
        (failedPermanently ? " FAILED: " : " RETRY SCHEDULED: ") +
        error.message,
    );
  }

  return true;
}

async function runOutboxWorker() {
  const { token, adminChatId, adminUserId } = getRubikaConfig();

  if (!token || !adminChatId || !adminUserId) {
    console.warn("Rubika outbox worker is waiting for bot environment variables.");
    return;
  }

  console.log("Rubika order notification outbox worker started.");

  while (true) {
    try {
      const processed = await processOneOutboxEvent();
      if (!processed) await delay(OUTBOX_INTERVAL_MS);
    } catch (error) {
      console.error("ORDER OUTBOX WORKER ERROR:", error.message);
      await delay(5000);
    }
  }
}

export async function startRubikaWorker() {
  const config = getRubikaConfig();

  if (!config.token || !config.adminChatId || !config.adminUserId) {
    console.warn(
      "Rubika worker was not started; configure the three RUBIKA_* variables to enable it.",
    );
    return;
  }

  // Validate credentials before starting both background loops.
  await rubikaRequest("getMe");

  void pollRubikaUpdates();
  void runOutboxWorker();
}
