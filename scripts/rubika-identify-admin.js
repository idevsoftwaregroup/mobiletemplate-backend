import "dotenv/config";

const token = process.env.RUBIKA_BOT_TOKEN?.trim();

if (!token) {
  console.error("RUBIKA_BOT_TOKEN is missing from backend .env");
  process.exit(1);
}

const response = await fetch(
  `https://botapi.rubika.ir/v3/${token}/getUpdates`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ limit: 100 }),
    signal: AbortSignal.timeout(15000),
  },
);

const result = await response.json().catch(() => null);

if (!response.ok || result?.status !== "OK") {
  console.error(
    "Rubika getUpdates failed:",
    result?.status_det || result?.message || response.status,
  );
  process.exit(1);
}

const updates = Array.isArray(result?.data?.updates)
  ? result.data.updates
  : [];

if (updates.length === 0) {
  console.log("No updates found.");
  console.log("Open the bot in Rubika, press Start, send /start, then run this command again.");
  process.exit(0);
}

console.log("Use the private chat belonging to your manager account.");
console.log("Do not share the bot token. The output below contains only IDs and update types.");
console.log("");

for (const item of updates) {
  const update = item?.update ?? item;
  const message = update?.new_message ?? update?.inline_message ?? item?.inline_message ?? null;

  if (!message) continue;

  console.log({
    chatId: update?.chat_id ?? message?.chat_id ?? item?.chat_id ?? null,
    userId: message?.sender_id ?? null,
    updateType: update?.type ?? item?.type ?? "unknown",
  });
}

if (result?.data?.next_offset_id) {
  console.log("");
  console.log("Updates were read without acknowledging the offset.");
  console.log("After setting RUBIKA_ADMIN_CHAT_ID and RUBIKA_ADMIN_USER_ID, start the backend worker.");
}
