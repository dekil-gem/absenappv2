import crypto from 'node:crypto';
import type { Response } from 'express';
import type { SessionInfo, SseEventMessage } from '../src/shared/types';
import { sanitizeSettingsForClient, sanitizeSettingsForPublic } from '../src/shared/rules';
import { matchesAssignedScope } from '../src/shared/rules';
import { loadSettings } from './storage';

interface SseClient {
  id: string;
  res: Response;
  session: SessionInfo | null;
}

const clients = new Map<string, SseClient>();

function writeSse(res: Response, event: SseEventMessage): void {
  try {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  } catch {
    // Client socket closed
  }
}

export function registerSseClient(res: Response, session: SessionInfo | null): string {
  const id = crypto.randomBytes(8).toString('hex');
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  clients.set(id, { id, res, session });

  const settings = loadSettings();
  writeSse(res, {
    type: 'connected',
    version: settings.version,
    timestamp: new Date().toISOString(),
    payload: {
      publicSettings: sanitizeSettingsForPublic(settings),
      clientCount: clients.size,
    },
  });

  return id;
}

export function unregisterSseClient(id: string): void {
  clients.delete(id);
}

/** Broadcasts settings updates safely: public fields to all, sanitized admin fields to staff */
export function broadcastSettingsUpdated(): void {
  const settings = loadSettings();
  const publicPayload = sanitizeSettingsForPublic(settings);
  const staffPayload = sanitizeSettingsForClient(settings);
  const ts = new Date().toISOString();

  for (const client of clients.values()) {
    const role = client.session?.role;
    if (role === 'admin' || role === 'petugas' || role === 'wali_kelas') {
      writeSse(client.res, {
        type: 'settings_updated',
        version: settings.version,
        timestamp: ts,
        payload: staffPayload,
      });
    } else {
      writeSse(client.res, {
        type: 'public_settings_updated',
        version: settings.version,
        timestamp: ts,
        payload: publicPayload,
      });
    }
  }
}

/** Broadcasts scoped domain events so parents/teachers never receive unrelated sensitive data */
export function broadcastDomainEvent(
  type: Exclude<SseEventMessage['type'], 'connected' | 'public_settings_updated' | 'settings_updated' | 'sync_heartbeat'>,
  meta?: { className?: string; studentId?: string; senderUserId?: string; summary?: string }
): void {
  const settings = loadSettings();
  const ts = new Date().toISOString();

  for (const client of clients.values()) {
    const role = client.session?.role;
    if (!role) continue;

    if (type === 'users_updated' || type === 'wa_logged') {
      if (role !== 'admin' && !(type === 'wa_logged' && role === 'petugas')) continue;
    }

    if (type === 'feedback_updated') {
      if (role === 'admin') {
        // admin sees all feedback updates
      } else if (role === 'orang_tua') {
        if (meta?.studentId && client.session?.studentId !== meta.studentId) continue;
        if (!meta?.studentId) continue;
      } else {
        if (meta?.senderUserId && client.session?.userId !== meta.senderUserId) continue;
        if (!meta?.senderUserId) continue;
      }
    }

    if (type === 'change_requests_updated') {
      if (role !== 'admin') {
        if (role !== 'wali_kelas') continue;
        if (meta?.senderUserId && client.session?.userId !== meta.senderUserId) continue;
        if (!meta?.senderUserId) continue;
      }
    }

    if (role === 'wali_kelas' && meta?.className && !matchesAssignedScope(meta.className, client.session?.assignedClass)) {
      continue;
    }

    if (role === 'orang_tua') {
      if (
        type !== 'attendance_updated' &&
        type !== 'leaves_updated' &&
        type !== 'feedback_updated' &&
        type !== 'data_reset'
      ) {
        continue;
      }
      if (meta?.studentId && client.session?.studentId !== meta.studentId) continue;
    }

    writeSse(client.res, {
      type,
      version: settings.version,
      timestamp: ts,
      payload: { summary: meta?.summary ?? '' },
    });
  }
}

/** Periodic master-settings sync heartbeat so connected clients align automatically */
export function startSseHeartbeat(): NodeJS.Timeout {
  return setInterval(() => {
    const settings = loadSettings();
    const publicPayload = sanitizeSettingsForPublic(settings);
    const ts = new Date().toISOString();
    for (const client of clients.values()) {
      writeSse(client.res, {
        type: 'sync_heartbeat',
        version: settings.version,
        timestamp: ts,
        payload: {
          version: settings.version,
          updatedAt: settings.updatedAt,
          publicSettings: publicPayload,
        },
      });
    }
  }, 15000);
}

export function getConnectedClientCount(): number {
  return clients.size;
}
