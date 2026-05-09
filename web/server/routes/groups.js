/**
 * Groups API — Chat rooms with invite system and admin controls.
 * 
 * Routes:
 *   POST   /api/groups              — Create a group (creator becomes admin)
 *   GET    /api/groups              — List all groups the user is a member of
 *   GET    /api/groups/:id          — Get group details + members
 *   POST   /api/groups/:id/invite   — Invite a device to the group
 *   POST   /api/groups/:id/join     — Accept an invite / join group
 *   POST   /api/groups/:id/leave    — Leave a group
 *   POST   /api/groups/:id/message  — Send a message to the group
 *   GET    /api/groups/:id/messages — Get group message history
 *   DELETE /api/groups/:id/messages/:msgId — Delete a message (admin only)
 *   GET    /api/groups/invites      — Get pending invites for this device
 *   POST   /api/groups/invites/:id/respond — Accept or reject an invite
 */

const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const tcpManager = require('../services/tcpManager');

// ─── HELPERS ────────────────────────────────────────────────────────────────

async function getSelfDeviceId() {
    const self = await tcpManager.getSelfDevice();
    return self.id;
}

// ─── CREATE GROUP ───────────────────────────────────────────────────────────

router.post('/', async (req, res) => {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Group name is required' });

    try {
        const selfId = await getSelfDeviceId();

        // Generate a random avatar color
        const colors = ['#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#06b6d4'];
        const avatarColor = colors[Math.floor(Math.random() * colors.length)];

        const group = await prisma.group.create({
            data: {
                name,
                description: description || null,
                avatarColor,
                creatorId: selfId,
                members: {
                    create: {
                        deviceId: selfId,
                        role: 'admin'
                    }
                }
            },
            include: {
                members: { include: { device: true } },
                creator: true
            }
        });

        // Broadcast group creation to connected peers
        tcpManager.tcpEvents.emit('group:created', group);

        res.json({ success: true, group });
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(409).json({ error: 'Group name already exists' });
        }
        console.error('Create group error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ─── LIST MY GROUPS ─────────────────────────────────────────────────────────

router.get('/', async (req, res) => {
    try {
        const selfId = await getSelfDeviceId();

        const groups = await prisma.group.findMany({
            where: {
                members: { some: { deviceId: selfId } }
            },
            include: {
                members: { include: { device: true } },
                creator: true,
                _count: { select: { messages: true } }
            },
            orderBy: { createdAt: 'desc' }
        });

        res.json(groups);
    } catch (error) {
        console.error('List groups error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ─── GET MY PENDING INVITES (must be before /:id to avoid param clash) ───────

router.get('/invites/pending', async (req, res) => {
    try {
        const selfId = await getSelfDeviceId();

        const invites = await prisma.groupInvite.findMany({
            where: {
                toDeviceId: selfId,
                status: 'pending'
            },
            include: {
                group: true,
                fromDevice: true
            },
            orderBy: { createdAt: 'desc' }
        });

        res.json(invites);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── RESPOND TO INVITE (must be before /:id) ─────────────────────────────────

router.post('/invites/:inviteId/respond', async (req, res) => {
    const { accept } = req.body;
    if (accept === undefined) return res.status(400).json({ error: 'accept (boolean) is required' });

    try {
        const selfId = await getSelfDeviceId();
        const invite = await prisma.groupInvite.findUnique({
            where: { id: req.params.inviteId },
            include: { group: true }
        });

        if (!invite) return res.status(404).json({ error: 'Invite not found' });
        if (invite.toDeviceId !== selfId) return res.status(403).json({ error: 'This invite is not for you' });
        if (invite.status !== 'pending') return res.status(409).json({ error: 'Invite already responded to' });

        // Update invite status
        await prisma.groupInvite.update({
            where: { id: invite.id },
            data: { status: accept ? 'accepted' : 'rejected' }
        });

        if (accept) {
            // Add as member
            await prisma.groupMember.create({
                data: {
                    groupId: invite.groupId,
                    deviceId: selfId,
                    role: 'member'
                }
            });

            // System message
            const self = await tcpManager.getSelfDevice();
            await prisma.groupMessage.create({
                data: {
                    groupId: invite.groupId,
                    fromDeviceId: selfId,
                    type: 'system',
                    text: `${self.displayName || self.hostname || self.ip} joined the group`
                }
            });

            tcpManager.tcpEvents.emit('group:member_joined', {
                groupId: invite.groupId,
                deviceId: selfId
            });
        }

        res.json({ success: true, accepted: accept });
    } catch (error) {
        console.error('Invite respond error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ─── GET GROUP DETAILS ──────────────────────────────────────────────────────

router.get('/:id', async (req, res) => {
    try {
        const group = await prisma.group.findUnique({
            where: { id: req.params.id },
            include: {
                members: { include: { device: true } },
                creator: true
            }
        });

        if (!group) return res.status(404).json({ error: 'Group not found' });
        res.json(group);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── INVITE TO GROUP ────────────────────────────────────────────────────────

router.post('/:id/invite', async (req, res) => {
    const { deviceIp } = req.body;
    if (!deviceIp) return res.status(400).json({ error: 'deviceIp is required' });

    try {
        const selfId = await getSelfDeviceId();
        const groupId = req.params.id;

        // Check if inviter is a member (preferably admin)
        const membership = await prisma.groupMember.findUnique({
            where: { groupId_deviceId: { groupId, deviceId: selfId } }
        });
        if (!membership) return res.status(403).json({ error: 'You are not a member of this group' });

        // Find target device
        let targetDevice = await prisma.device.findUnique({ where: { ip: deviceIp } });
        if (!targetDevice) {
            // Create device entry if doesn't exist
            targetDevice = await prisma.device.create({
                data: { ip: deviceIp, isSelf: false }
            });
        }

        // Check if already a member
        const existingMember = await prisma.groupMember.findUnique({
            where: { groupId_deviceId: { groupId, deviceId: targetDevice.id } }
        });
        if (existingMember) return res.status(409).json({ error: 'Device is already a member' });

        // Create invite
        const invite = await prisma.groupInvite.upsert({
            where: { groupId_toDeviceId: { groupId, toDeviceId: targetDevice.id } },
            update: { status: 'pending', fromDeviceId: selfId },
            create: {
                groupId,
                fromDeviceId: selfId,
                toDeviceId: targetDevice.id,
                status: 'pending'
            },
            include: {
                group: true,
                fromDevice: true
            }
        });

        // Notify the target via Socket.IO / TCP if connected
        tcpManager.tcpEvents.emit('group:invite', {
            invite,
            targetIp: deviceIp
        });

        res.json({ success: true, invite });
    } catch (error) {
        console.error('Invite error:', error);
        res.status(500).json({ error: error.message });
    }
});

// (invites routes moved above /:id)

// ─── JOIN GROUP (direct join for groups on same network) ─────────────────────

router.post('/:id/join', async (req, res) => {
    try {
        const selfId = await getSelfDeviceId();
        const groupId = req.params.id;

        // Check not already member
        const existing = await prisma.groupMember.findUnique({
            where: { groupId_deviceId: { groupId, deviceId: selfId } }
        });
        if (existing) return res.status(409).json({ error: 'Already a member' });

        await prisma.groupMember.create({
            data: { groupId, deviceId: selfId, role: 'member' }
        });

        const self = await tcpManager.getSelfDevice();
        await prisma.groupMessage.create({
            data: {
                groupId,
                fromDeviceId: selfId,
                type: 'system',
                text: `${self.displayName || self.hostname || self.ip} joined the group`
            }
        });

        tcpManager.tcpEvents.emit('group:member_joined', { groupId, deviceId: selfId });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── LEAVE GROUP ────────────────────────────────────────────────────────────

router.post('/:id/leave', async (req, res) => {
    try {
        const selfId = await getSelfDeviceId();
        const groupId = req.params.id;

        await prisma.groupMember.delete({
            where: { groupId_deviceId: { groupId, deviceId: selfId } }
        });

        const self = await tcpManager.getSelfDevice();
        await prisma.groupMessage.create({
            data: {
                groupId,
                fromDeviceId: selfId,
                type: 'system',
                text: `${self.displayName || self.hostname || self.ip} left the group`
            }
        });

        tcpManager.tcpEvents.emit('group:member_left', { groupId, deviceId: selfId });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── SEND GROUP MESSAGE ─────────────────────────────────────────────────────

router.post('/:id/message', async (req, res) => {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'text is required' });

    try {
        const selfId = await getSelfDeviceId();
        const groupId = req.params.id;

        // Verify membership
        const member = await prisma.groupMember.findUnique({
            where: { groupId_deviceId: { groupId, deviceId: selfId } }
        });
        if (!member) return res.status(403).json({ error: 'Not a member of this group' });

        const msg = await prisma.groupMessage.create({
            data: {
                groupId,
                fromDeviceId: selfId,
                type: 'chat',
                text: text.slice(0, 2000) // Max 2000 chars
            },
            include: { fromDevice: true }
        });

        // Broadcast to all group members who are currently connected
        const members = await prisma.groupMember.findMany({
            where: { groupId },
            include: { device: true }
        });

        for (const m of members) {
            if (m.deviceId !== selfId) {
                // Send via TCP if connected
                const socket = tcpManager.getSocket(m.device.ip);
                if (socket) {
                    try {
                        const payload = JSON.stringify({
                            type: 'group_msg',
                            groupId,
                            text: msg.text,
                            fromIp: (await tcpManager.getSelfDevice()).ip,
                            fromName: msg.fromDevice.displayName || msg.fromDevice.hostname || msg.fromDevice.ip,
                            timestamp: msg.timestamp.toISOString(),
                            msgId: msg.id
                        }) + '\n';
                        socket.write(payload);
                    } catch (err) {
                        console.error(`Failed to send group msg to ${m.device.ip}:`, err.message);
                    }
                }
            }
        }

        // Emit for local Socket.IO
        tcpManager.tcpEvents.emit('group:message', {
            id: msg.id,
            groupId,
            text: msg.text,
            type: 'chat',
            fromDeviceId: selfId,
            fromDevice: msg.fromDevice,
            timestamp: msg.timestamp,
            isMine: true
        });

        res.json({ success: true, message: msg });
    } catch (error) {
        console.error('Group message error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ─── GET GROUP MESSAGES ─────────────────────────────────────────────────────

router.get('/:id/messages', async (req, res) => {
    try {
        const messages = await prisma.groupMessage.findMany({
            where: {
                groupId: req.params.id,
                deleted: false
            },
            include: { fromDevice: true },
            orderBy: { timestamp: 'asc' },
            take: 200 // Last 200 messages
        });

        res.json(messages);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─── DELETE MESSAGE (admin only) ────────────────────────────────────────────

router.delete('/:id/messages/:msgId', async (req, res) => {
    try {
        const selfId = await getSelfDeviceId();
        const groupId = req.params.id;

        // Check admin
        const membership = await prisma.groupMember.findUnique({
            where: { groupId_deviceId: { groupId, deviceId: selfId } }
        });
        if (!membership || membership.role !== 'admin') {
            return res.status(403).json({ error: 'Only admins can delete messages' });
        }

        await prisma.groupMessage.update({
            where: { id: req.params.msgId },
            data: { deleted: true }
        });

        tcpManager.tcpEvents.emit('group:message_deleted', {
            groupId,
            messageId: req.params.msgId
        });

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
