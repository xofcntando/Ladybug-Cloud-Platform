/* Seeds a throwaway data dir with one demo account and the linked bot, so the
 * console (and the Ladybug Agent panel) can be inspected in a browser.
 *
 *   DATA_DIR=/tmp/lbdemo node test/seed-ui.js
 */
const path = require('path');
const fs = require('fs');

const DIR = process.env.DATA_DIR || '/tmp/lbdemo';
fs.mkdirSync(DIR, { recursive: true });
process.env.DATA_DIR = DIR;

const db = require('../lib/store');
const billing = require('../lib/billing');

const LINKED = process.env.AGENT_BOT_ID || 'db4ca5cb354a0d93ef';

const d = db.data;
d.users = [];
d.bots = [];
d.messages = [];
d.payments = [];

const user = {
  id: 'u_demo_owner',
  username: 'demo',
  email: 'demo@example.com',
  passwordHash: require('bcryptjs').hashSync('demo1234', 10),
  isAdmin: true,
  plan: 'pro',
  botLimit: 5,
  createdAt: new Date().toISOString(),
  termsAcceptedAt: new Date().toISOString(),
  termsVersion: '2026-11-05',
  trialEndsAt: Date.now() + billing.cfg.trialDays * billing.DAY,
  coins: 240,
  regIp: '127.0.0.1',
};
d.users.push(user);

d.bots.push({
  id: LINKED,
  userId: user.id,
  name: 'Ladybug Support',
  sessionId: 'ladybug-support-session',
  autoRestart: true,
  createdAt: new Date(Date.now() - 26 * 864e5).toISOString(),
  status: 'stopped',
});

// A second bot, to prove the agent refuses to appear anywhere else.
d.bots.push({
  id: 'aaaa1111bbbb2222cccc',
  userId: user.id,
  name: 'Second Bot',
  sessionId: 'second-bot-session',
  autoRestart: true,
  createdAt: new Date().toISOString(),
  status: 'stopped',
});

db.save();
console.log('seeded', DIR, 'user=demo / demo1234', 'linked bot=' + LINKED);
