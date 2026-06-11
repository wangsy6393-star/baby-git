const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = 3456;
const JWT_SECRET = 'baby-feeding-secret-key-2026';

// Multer setup for baby photos
const storage = multer.diskStorage({
  destination: path.join(__dirname, 'uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `baby-${Date.now()}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

// ======== Auth Middleware ========
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: '未登录' });
  try {
    const token = header.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    req.username = decoded.username;
    next();
  } catch { res.status(401).json({ error: '登录已过期' }); }
}

// ======== Auth Routes ========
app.post('/api/register', (req, res) => {
  const { username, password, displayName } = req.body;
  if (!username || !password) return res.status(400).json({ error: '用户名和密码不能为空' });
  if (username.length < 2) return res.status(400).json({ error: '用户名至少2个字符' });
  if (password.length < 4) return res.status(400).json({ error: '密码至少4个字符' });
  if (db.findUserByUsername(username)) return res.status(400).json({ error: '用户名已存在' });
  const hash = bcrypt.hashSync(password, 10);
  const user = db.createUser(username, hash, displayName || username);
  // If coming from an invite, don't auto-create group
  const { inviteToken } = req.body;
  let group = null;
  if (inviteToken) {
    const inv = db.findInvitationByToken(inviteToken);
    if (inv && inv.status === 'pending') {
      db.acceptInvitation(inviteToken, user.id);
      group = db.findGroupById(inv.groupId);
    }
  }
  if (!group) {
    group = db.createGroup('我的宝宝', user.id);
  }
  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user, group });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.findUserByUsername(username);
  if (!user) return res.status(400).json({ error: '用户名或密码错误' });
  if (!bcrypt.compareSync(password, user.passwordHash)) return res.status(400).json({ error: '用户名或密码错误' });
  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, username: user.username, displayName: user.displayName } });
});

app.get('/api/me', auth, (req, res) => {
  const user = db.findUserById(req.userId);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  res.json({ id: user.id, username: user.username, displayName: user.displayName });
});

// ======== Groups Routes ========
app.get('/api/groups', auth, (req, res) => {
  const groups = db.findUserGroups(req.userId);
  res.json(groups);
});

app.post('/api/groups', auth, (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: '请输入宝宝姓名' });
  const group = db.createGroup(name, req.userId);
  res.json(group);
});

app.put('/api/groups/:id', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupAdmin(groupId, req.userId)) return res.status(403).json({ error: '只有群管理员可以修改' });
  const group = db.updateGroup(groupId, req.body);
  if (!group) return res.status(404).json({ error: '群组不存在' });
  res.json(group);
});

app.post('/api/groups/:id/photo', auth, upload.single('photo'), (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupAdmin(groupId, req.userId)) return res.status(403).json({ error: '只有群管理员可以修改' });
  if (!req.file) return res.status(400).json({ error: '请选择图片' });
  const photoPath = '/uploads/' + req.file.filename;
  const group = db.updateGroup(groupId, { photoPath });
  res.json(group);
});

app.get('/api/groups/:id/members', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const members = db.getGroupMembers(groupId);
  res.json(members);
});

app.delete('/api/groups/:id/members/:userId', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  const targetUserId = parseInt(req.params.userId);
  if (!db.isGroupAdmin(groupId, req.userId)) return res.status(403).json({ error: '只有管理员可以移除成员' });
  if (targetUserId === req.userId) return res.status(400).json({ error: '不能移除自己' });
  db.removeGroupMember(groupId, targetUserId);
  res.json({ success: true });
});

// ======== Feeding Records ========
app.get('/api/groups/:id/feedings', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const { date } = req.query;
  if (!date) return res.status(400).json({ error: '请提供日期' });
  const records = db.getFeedingRecords(groupId, date);
  res.json(records);
});

app.post('/api/groups/:id/feedings', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const { date, time, amount, type } = req.body;
  if (!date || !time || !amount || !type) return res.status(400).json({ error: '请填写完整信息' });
  const rec = db.addFeedingRecord(groupId, req.userId, date, time, parseInt(amount), type);
  res.json(rec);
});

app.delete('/api/groups/:id/feedings/:recordId', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  const recordId = parseInt(req.params.recordId);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  db.deleteFeedingRecord(recordId, groupId);
  res.json({ success: true });
});

app.put('/api/groups/:id/feedings/:recordId', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  const recordId = parseInt(req.params.recordId);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const rec = db.updateFeedingRecord(recordId, groupId, req.body);
  if (!rec) return res.status(404).json({ error: '记录不存在' });
  res.json(rec);
});

// ======== Weight Records ========
app.get('/api/groups/:id/weight', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const { date } = req.query;
  if (!date) return res.status(400).json({ error: '请提供日期' });
  const rec = db.getWeightRecord(groupId, date);
  res.json(rec || { weight: null });
});

app.post('/api/groups/:id/weight', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const { date, weight } = req.body;
  if (!date || weight === undefined) return res.status(400).json({ error: '请填写完整信息' });
  const rec = db.upsertWeightRecord(groupId, req.userId, date, parseFloat(weight));
  res.json(rec);
});

// ======== Weekly Stats ========
app.get('/api/groups/:id/weekly', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupMember(groupId, req.userId)) return res.status(403).json({ error: '无权限' });
  const offset = parseInt(req.query.offset) || 0;
  const data = db.getWeeklyFeedings(groupId, offset);
  res.json(data);
});

// ======== Invitations ========
app.post('/api/groups/:id/invitations', auth, (req, res) => {
  const groupId = parseInt(req.params.id);
  if (!db.isGroupAdmin(groupId, req.userId)) return res.status(403).json({ error: '只有管理员可以邀请' });
  const { type } = req.body;
  const inv = db.createInvitation(groupId, req.userId, null, type || 'join_group');
  res.json({ token: inv.token, message: '邀请链接已生成', link: `/invite?token=${inv.token}` });
});

app.get('/api/invitations/:token/info', (req, res) => {
  const inv = db.findInvitationByToken(req.params.token);
  if (!inv || inv.status !== 'pending') return res.status(404).json({ error: '邀请无效或已过期' });
  const inviter = db.findUserById(inv.inviterId);
  const group = db.findGroupById(inv.groupId);
  res.json({
    type: inv.type,
    inviterName: inviter ? inviter.displayName : '?',
    groupName: group ? group.name : '?',
    status: inv.status
  });
});

app.post('/api/invitations/:token/accept', auth, (req, res) => {
  const inv = db.acceptInvitation(req.params.token, req.userId);
  if (!inv) return res.status(404).json({ error: '邀请无效或已过期' });
  res.json({ message: '已加入', groupId: inv.groupId });
});

app.get('/api/invitations/pending', auth, (req, res) => {
  const user = db.findUserById(req.userId);
  if (!user) return res.json([]);
  // Check invitations by username (treat as email for simplicity in single-machine demo)
  const invs = db.getUserPendingInvitations(user.username);
  const result = invs.map(inv => {
    const inviter = db.findUserById(inv.inviterId);
    const group = db.findGroupById(inv.groupId);
    return { ...inv, inviterName: inviter ? inviter.displayName : '?', groupName: group ? group.name : '?' };
  });
  res.json(result);
});

// ======== Invite new user (creates a new group for new user) ========
app.post('/api/invitations/new-user', auth, (req, res) => {
  // For new-user invite, we need a group context - create invitation linked to user's primary group
  const groups = db.findUserGroups(req.userId);
  if (groups.length === 0) return res.status(400).json({ error: '请先创建群组' });
  const inv = db.createInvitation(groups[0].id, req.userId, null, 'new_group');
  res.json({ token: inv.token, message: '邀请链接已生成', link: `/invite?token=${inv.token}` });
});

// ======== Fallback: serve index.html for SPA routes ========
app.get(['/invite', '/app', '/'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🍼 宝宝喂养记录服务已启动: http://localhost:${PORT}`);
  console.log(`📝 首次使用请注册账号`);
});
