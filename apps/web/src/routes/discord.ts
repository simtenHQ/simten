import { createFileRoute } from '@tanstack/react-router';

/**
 * simten.dev/discord, forwarding to the server's invite.
 *
 * Every Discord link (the game, the footer, the README) points here rather
 * than at the invite, so a new invite is a change to this one line. A 302, not
 * a 301: browsers keep a permanent redirect, and that would pin the old invite.
 * Not prerendered (it is not in vite.config.ts's page list), so the worker
 * answers it.
 */
const DISCORD_INVITE = 'https://discord.gg/Uv3M8YuEbj';

export const Route = createFileRoute('/discord')({
  server: {
    handlers: {
      GET: () => Response.redirect(DISCORD_INVITE, 302),
    },
  },
});
