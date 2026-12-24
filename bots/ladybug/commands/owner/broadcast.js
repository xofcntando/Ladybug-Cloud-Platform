/**
 * Broadcast Command - Send message to groups (owner only)
 *
 * Ban-risk aware: recipients are paced 3-5s apart (randomised), the batch is
 * capped, system JIDs are skipped and the reply warns about WhatsApp limits.
 */

const MAX_RECIPIENTS = Math.max(1, Number(process.env.BROADCAST_MAX_RECIPIENTS) || 25);
const MIN_GAP_MS = Math.max(1000, Number(process.env.BROADCAST_MIN_GAP_MS) || 3000);
const MAX_GAP_MS = Math.max(MIN_GAP_MS, Number(process.env.BROADCAST_MAX_GAP_MS) || 5000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = {
    name: 'broadcast',
    aliases: ['bc'],
    category: 'owner',
    description: 'Broadcast message to all chats (paced, capped)',
    usage: '.broadcast <message>',
    ownerOnly: true,

    async execute(sock, msg, args, extra) {
      try {
        if (args.length === 0) {
          return extra.reply('❌ Usage: .broadcast <message>\n\nExample: .broadcast Hello everyone!');
        }

        const message = args.join(' ');
        const chats = await sock.groupFetchAllParticipating();
        const groups = Object.values(chats || {}).filter((g) => {
          const id = String(g?.id || '');
          if (!id) return false;
          if (id.includes('@broadcast') || id.includes('@newsletter') || id.includes('status.broadcast')) return false;
          return true;
        });

        if (!groups.length) return extra.reply('❌ No groups available to broadcast to.');

        const batch = groups.slice(0, MAX_RECIPIENTS);
        await extra.reply(
          `📢 *Broadcast started*\n\n` +
          `Recipients: *${batch.length}*${groups.length > batch.length ? ` of ${groups.length} (capped at ${MAX_RECIPIENTS})` : ''}\n` +
          `Pace: *${Math.round(MIN_GAP_MS / 1000)}-${Math.round(MAX_GAP_MS / 1000)}s* between chats\n\n` +
          `⚠️ *Ban risk:* mass messaging can get a WhatsApp account restricted. Keep broadcasts rare and relevant.`
        );

        let success = 0;
        let failed = 0;

        for (let i = 0; i < batch.length; i += 1) {
          const group = batch[i];
          try {
            await sock.sendMessage(group.id, {
              text: `📢 *BROADCAST MESSAGE*\n\n${message}\n\n_This is a broadcast message from bot owner_`
            });
            success++;
          } catch (e) {
            failed++;
          }
          if (i < batch.length - 1) {
            const gap = MIN_GAP_MS + Math.floor(Math.random() * Math.max(0, MAX_GAP_MS - MIN_GAP_MS));
            await sleep(gap);
          }
        }

        await extra.reply(
          `✅ Broadcast complete!\n\n✅ Success: ${success}\n❌ Failed: ${failed}\n` +
          `⏱️ Paced ${Math.round(MIN_GAP_MS / 1000)}-${Math.round(MAX_GAP_MS / 1000)}s apart to reduce ban risk.`
        );

      } catch (error) {
        await extra.reply(`❌ Error: ${error.message}`);
      }
    }
  };
