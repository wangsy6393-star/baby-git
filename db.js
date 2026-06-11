const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.json');

let data = null;

function load() {
  if (data) return data;
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    data = JSON.parse(raw);
    if (!data.users) data.users = [];
    if (!data.groups) data.groups = [];
    if (!data.groupMembers) data.groupMembers = [];
    if (!data.feedingRecords) data.feedingRecords = [];
    if (!data.weightRecords) data.weightRecords = [];
    if (!data.invitations) data.invitations = [];
    if (!data.nextId) data.nextId = 1;
  } catch {
    data = { users: [], groups: [], groupMembers: [], feedingRecords: [], weightRecords: [], invitations: [], nextId: 1 };
  }
  return data;
}

function save() {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function nextId() {
  return data.nextId++;
}

// ======== Users ========
function createUser(username, passwordHash, displayName) {
  const d = load();
  const user = { id: nextId(), username, passwordHash, displayName, createdAt: new Date().toISOString() };
  d.users.push(user);
  save();
  return { id: user.id, username: user.username, displayName: user.displayName };
}

function findUserByUsername(username) {
  return load().users.find(u => u.username === username);
}

function findUserById(id) {
  return load().users.find(u => u.id === id);
}

// ======== Groups ========
function createGroup(name, adminUserId) {
  const d = load();
  const group = { id: nextId(), name, birthDate: '', photoPath: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdBy: adminUserId };
  d.groups.push(group);
  d.groupMembers.push({ groupId: group.id, userId: adminUserId, role: 'admin', joinedAt: new Date().toISOString() });
  save();
  return group;
}

function updateGroup(id, updates) {
  const d = load();
  const g = d.groups.find(g => g.id === id);
  if (!g) return null;
  if (updates.name !== undefined) g.name = updates.name;
  if (updates.birthDate !== undefined) g.birthDate = updates.birthDate;
  if (updates.photoPath !== undefined) g.photoPath = updates.photoPath;
  g.updatedAt = new Date().toISOString();
  save();
  return g;
}

function findUserGroups(userId) {
  const d = load();
  const memberships = d.groupMembers.filter(m => m.userId === userId);
  return memberships.map(m => {
    const g = d.groups.find(g => g.id === m.groupId);
    if (!g) return null;
    return { ...g, role: m.role, joinedAt: m.joinedAt };
  }).filter(Boolean);
}

function findGroupById(id) {
  return load().groups.find(g => g.id === id) || null;
}

function getGroupMembers(groupId) {
  const d = load();
  return d.groupMembers.filter(m => m.groupId === groupId).map(m => {
    const u = d.users.find(u => u.id === m.userId);
    return { userId: m.userId, username: u ? u.username : '?', displayName: u ? u.displayName : '?', role: m.role, joinedAt: m.joinedAt };
  });
}

function isGroupMember(groupId, userId) {
  return load().groupMembers.some(m => m.groupId === groupId && m.userId === userId);
}

function isGroupAdmin(groupId, userId) {
  return load().groupMembers.some(m => m.groupId === groupId && m.userId === userId && m.role === 'admin');
}

function addGroupMember(groupId, userId, role) {
  const d = load();
  if (d.groupMembers.some(m => m.groupId === groupId && m.userId === userId)) return false;
  d.groupMembers.push({ groupId, userId, role: role || 'member', joinedAt: new Date().toISOString() });
  save();
  return true;
}

function removeGroupMember(groupId, userId) {
  const d = load();
  const idx = d.groupMembers.findIndex(m => m.groupId === groupId && m.userId === userId);
  if (idx === -1) return false;
  d.groupMembers.splice(idx, 1);
  save();
  return true;
}

// ======== Feeding Records ========
function getFeedingRecords(groupId, date) {
  const d = load();
  return d.feedingRecords.filter(r => r.groupId === groupId && r.date === date)
    .sort((a, b) => a.time.localeCompare(b.time));
}

function addFeedingRecord(groupId, userId, date, time, amount, type) {
  const d = load();
  const rec = { id: nextId(), groupId, recordedBy: userId, date, time, amount, type, createdAt: new Date().toISOString() };
  d.feedingRecords.push(rec);
  save();
  return rec;
}

function deleteFeedingRecord(id, groupId) {
  const d = load();
  const idx = d.feedingRecords.findIndex(r => r.id === id && r.groupId === groupId);
  if (idx === -1) return false;
  d.feedingRecords.splice(idx, 1);
  save();
  return true;
}

function getWeeklyFeedings(groupId, weekOffset) {
  const d = load();
  const today = new Date();
  const dayOfWeek = today.getDay();
  const monOff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + monOff + weekOffset * 7);
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    dates.push({ dateStr: `${y}-${m}-${day}`, label: `${dt.getMonth()+1}/${dt.getDate()}`, dt });
  }
  const result = dates.map(dd => {
    const records = d.feedingRecords.filter(r => r.groupId === groupId && r.date === dd.dateStr);
    let breast = 0, formula = 0;
    records.forEach(r => { if (r.type === '母乳') breast += r.amount; else formula += r.amount; });
    const wr = d.weightRecords.find(w => w.groupId === groupId && w.date === dd.dateStr);
    return {
      date: dd.dateStr,
      label: dd.label,
      breast,
      formula,
      total: breast + formula,
      weight: wr ? wr.weight : null
    };
  });
  return result;
}

// ======== Weight Records ========
function getWeightRecord(groupId, date) {
  return load().weightRecords.find(w => w.groupId === groupId && w.date === date) || null;
}

function upsertWeightRecord(groupId, userId, date, weight) {
  const d = load();
  const existing = d.weightRecords.find(w => w.groupId === groupId && w.date === date);
  if (existing) {
    existing.weight = weight;
    existing.recordedBy = userId;
    existing.updatedAt = new Date().toISOString();
    save();
    return existing;
  }
  const rec = { id: nextId(), groupId, recordedBy: userId, date, weight, createdAt: new Date().toISOString() };
  d.weightRecords.push(rec);
  save();
  return rec;
}

// ======== Invitations ========
function createInvitation(groupId, inviterId, inviteeEmail, type) {
  const d = load();
  const { v4: uuidv4 } = require('uuid');
  const token = uuidv4();
  const inv = { id: nextId(), groupId, inviterId, inviteeEmail: inviteeEmail || null, inviteeId: null, type, status: 'pending', token, createdAt: new Date().toISOString() };
  d.invitations.push(inv);
  save();
  return inv;
}

function findInvitationByToken(token) {
  return load().invitations.find(i => i.token === token) || null;
}

function acceptInvitation(token, userId) {
  const d = load();
  const inv = d.invitations.find(i => i.token === token && i.status === 'pending');
  if (!inv) return null;
  inv.status = 'accepted';
  inv.inviteeId = userId;
  if (inv.groupId) {
    addGroupMember(inv.groupId, userId, 'member');
  }
  if (inv.type === 'new_group') {
    // Create a new empty group for the invited user
    const d2 = load();
    const inviter = d2.users.find(u => u.id === inv.inviterId);
    const inviterGroup = d2.groups.find(g => g.id === inv.groupId);
    const newGroup = createGroup(inviterGroup ? inviterGroup.name + '(副本)' : '我的宝宝', userId);
    // Set the invited user as admin of the new group
    d2.groupMembers = d2.groupMembers.filter(m => !(m.groupId === newGroup.id && m.userId === userId));
    d2.groupMembers.push({ groupId: newGroup.id, userId, role: 'admin', joinedAt: new Date().toISOString() });
    save();
  }
  save();
  return inv;
}

function getUserPendingInvitations(userEmail) {
  const d = load();
  return d.invitations.filter(i => i.inviteeEmail === userEmail && i.status === 'pending');
}

function updateFeedingRecord(id, groupId, updates) {
  const d = load();
  const rec = d.feedingRecords.find(r => r.id === id && r.groupId === groupId);
  if (!rec) return null;
  if (updates.time !== undefined) rec.time = updates.time;
  if (updates.amount !== undefined) rec.amount = parseInt(updates.amount);
  if (updates.type !== undefined) rec.type = updates.type;
  save();
  return rec;
}
module.exports = {
  load,
  createUser,
  findUserByUsername,
  findUserById,
  createGroup,
  updateGroup,
  findUserGroups,
  findGroupById,
  getGroupMembers,
  isGroupMember,
  isGroupAdmin,
  addGroupMember,
  removeGroupMember,
  getFeedingRecords,
  addFeedingRecord,
  deleteFeedingRecord,
  updateFeedingRecord,
  getWeeklyFeedings,
  getWeightRecord,
  upsertWeightRecord,
  createInvitation,
  findInvitationByToken,
  acceptInvitation,
  getUserPendingInvitations,
  save
};
