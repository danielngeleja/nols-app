import Redis from 'ioredis';
import { getRedisTlsOptions } from "./redisTls.js";

let client: Redis | null = null;
let connectionAttempts = 0;
let missingProductionConfigurationLogged = false;
const CONNECTION_TIMEOUT = 5000; // 5 seconds

/**
 * Redis must never hold an HTTP request hostage. Every GET passes through
 * several Redis calls (CSRF token, rate limits) before route code runs. With
 * no command timeout, a connection that died silently (a cloud NAT or proxy
 * dropping an idle socket without a reset) left each command waiting forever,
 * which surfaced as 20 s client timeouts across the app.
 *
 * - commandTimeout: any single command fails after this long; callers already
 *   fall back to memory or the database.
 * - socketTimeout: a socket that owes replies and receives nothing is destroyed,
 *   so the client reconnects instead of waiting on a dead line.
 * - keepAlive: the OS probes idle sockets so a dropped one is noticed.
 */
const COMMAND_TIMEOUT_MS = (() => {
  const raw = Number(process.env.REDIS_COMMAND_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 100 ? Math.min(raw, 10_000) : 1500;
})();
const SOCKET_TIMEOUT_MS = 5000;
const KEEPALIVE_MS = 10_000;

function resolveRedisUrl(): string | null {
  const configured = String(process.env.REDIS_URL || "").trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") {
    if (!missingProductionConfigurationLogged) {
      console.error(
        "[REDIS] REDIS_URL is not configured in production. Shared cache and worker leasing are unavailable.",
      );
      missingProductionConfigurationLogged = true;
    }
    return null;
  }

  return "redis://localhost:6379";
}

function createRedisClient(url: string): Redis {
  return new Redis(url, {
    ...getRedisTlsOptions(url),
    connectTimeout: CONNECTION_TIMEOUT,
    commandTimeout: COMMAND_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    keepAlive: KEEPALIVE_MS,
    lazyConnect: true, // Connection happens automatically on first command
    // Never give up: a client that stopped retrying stayed dead until the next
    // deploy. Backoff is capped and commands are bounded by commandTimeout, so
    // retrying costs nothing while Redis is away.
    retryStrategy: (times) => {
      const delay = Math.min(times * 200, 5000);
      if (times <= 3 || times % 20 === 0) console.warn(`[REDIS] Reconnect attempt ${times}. Retrying in ${delay}ms...`);
      return delay;
    },
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true, // Queue commands while connecting - allows lazy connect to work properly
  });
}

export function getRedis(): Redis | null {
  // A client that ended (closed by a fatal error or quit) never reconnects on
  // its own; start a fresh one rather than failing every call until restart.
  if (client && client.status === "end") {
    client.removeAllListeners();
    client = null;
  }
  if (!client) {
    try {
      const url = resolveRedisUrl();
      if (!url) return null;
      client = createRedisClient(url);
      connectionAttempts = 0;
      
      // Set up event handlers (only once when client is created)
      client.on('error', (err) => {
        // Filter out common connection-in-progress messages to reduce noise
        const errorMsg = err?.message || '';
        if (!errorMsg.includes('Connection is closed') && 
            !errorMsg.includes('already connecting') &&
            !errorMsg.includes('already connected')) {
          if (errorMsg.includes('ECONNREFUSED') || errorMsg.includes('ENOTFOUND')) {
            console.error('[REDIS] Redis server appears to be unavailable. Check REDIS_URL environment variable.');
          } else {
            console.error('[REDIS] Connection error:', errorMsg);
          }
        }
      });
      
      client.on('connect', () => {
        console.log('[REDIS] Connected successfully');
        connectionAttempts = 0; // Reset on successful connection
      });
      
      client.on('close', () => {
        // Connection closed - ioredis will reconnect automatically on next command
        console.warn('[REDIS] Connection closed');
      });
      
      client.on('ready', () => {
        console.log('[REDIS] Ready to accept commands');
        connectionAttempts = 0; // Reset on successful connection
      });
      
      // Eagerly connect so status reaches 'ready' before the first cache check
      client.connect().catch(() => {
        // Errors are handled by the 'error' event handler above
      });
    } catch (err: any) {
      console.error('[REDIS] Failed to create client:', err?.message || 'Unknown error');
      client = null;
    }
  }
  
  // Return client - connection will be established automatically on first command
  // If connection fails, commands will fail gracefully and retryStrategy will handle reconnection
  return client;
}
