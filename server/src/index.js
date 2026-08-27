import 'dotenv/config';
import dns from 'node:dns';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { body, param, validationResult } from 'express-validator';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import morgan from 'morgan';
import multer from 'multer';
import mongoose from 'mongoose';
import { Server } from 'socket.io';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const JWT_SECRET = process.env.JWT_SECRET || 'campus-voice-local-secret';
if (process.env.DNS_SERVERS) dns.setServers(process.env.DNS_SERVERS.split(',').map((server) => server.trim()).filter(Boolean));
const statuses = ['Submitted', 'Under Review', 'In Progress', 'Resolved', 'Closed', 'Escalated'];
const departments = ['Infrastructure', 'Hostel', 'IT / Wi-Fi', 'Academics', 'Cleanliness', 'Transportation'];
const priorityWeights = { Low: 1, Medium: 2, High: 3, Critical: 4 };

let users = [
  { id: 'u-student', name: 'Aarav Sharma', email: 'student@campus.local', role: 'student', department: null, password: bcrypt.hashSync('password123', 12) },
  { id: 'u-staff', name: 'Meera Nair', email: 'staff@campus.local', role: 'staff', department: 'Infrastructure', password: bcrypt.hashSync('password123', 12) },
  { id: 'u-admin', name: 'Dr. Rohan Iyer', email: 'admin@campus.local', role: 'admin', department: null, password: bcrypt.hashSync('password123', 12) }
];

const now = Date.now();
let complaints = [
  { id: 'CV-1042', title: 'Water purifier on second floor is leaking', description: 'The purifier near Lab 2 has been leaking since this morning and the floor is slippery.', category: 'Infrastructure', priority: 'High', status: 'In Progress', location: 'Science Block · Floor 2', createdBy: 'u-student', assignee: 'Meera Nair', createdAt: new Date(now - 1000 * 60 * 60 * 5).toISOString(), updatedAt: new Date(now - 1000 * 60 * 18).toISOString(), comments: [{ id: 'c1', author: 'Meera Nair', text: 'Maintenance has been notified. A replacement valve is on the way.', createdAt: new Date(now - 1000 * 60 * 18).toISOString() }], timeline: [{ status: 'Submitted', at: new Date(now - 1000 * 60 * 60 * 5).toISOString() }, { status: 'Under Review', at: new Date(now - 1000 * 60 * 60 * 4).toISOString() }, { status: 'In Progress', at: new Date(now - 1000 * 60 * 18).toISOString() }] },
  { id: 'CV-1041', title: 'Wi-Fi drops in the library reading room', description: 'Connection drops every few minutes in the north reading room.', category: 'IT / Wi-Fi', priority: 'Medium', status: 'Under Review', location: 'Central Library · North Wing', createdBy: 'u-student', assignee: 'IT Helpdesk', createdAt: new Date(now - 1000 * 60 * 60 * 26).toISOString(), updatedAt: new Date(now - 1000 * 60 * 60 * 3).toISOString(), comments: [], timeline: [{ status: 'Submitted', at: new Date(now - 1000 * 60 * 60 * 26).toISOString() }, { status: 'Under Review', at: new Date(now - 1000 * 60 * 60 * 3).toISOString() }] },
  { id: 'CV-1038', title: 'Hostel common room fan not working', description: 'The ceiling fan makes a noise and does not start.', category: 'Hostel', priority: 'Low', status: 'Resolved', location: 'Hostel A · Common Room', createdBy: 'u-student', assignee: 'Hostel Works', createdAt: new Date(now - 1000 * 60 * 60 * 72).toISOString(), updatedAt: new Date(now - 1000 * 60 * 60 * 41).toISOString(), comments: [], timeline: [{ status: 'Submitted', at: new Date(now - 1000 * 60 * 60 * 72).toISOString() }, { status: 'Under Review', at: new Date(now - 1000 * 60 * 60 * 68).toISOString() }, { status: 'In Progress', at: new Date(now - 1000 * 60 * 60 * 60).toISOString() }, { status: 'Resolved', at: new Date(now - 1000 * 60 * 60 * 41).toISOString() }] }
];
let notifications = [];

const userSchema = new mongoose.Schema({ id: { type: String, unique: true }, name: String, email: { type: String, unique: true }, role: String, department: String, password: String }, { strict: false });
const complaintSchema = new mongoose.Schema({ id: { type: String, unique: true }, comments: Array, timeline: Array }, { strict: false });
const notificationSchema = new mongoose.Schema({ id: { type: String, unique: true }, complaintId: String, recipientId: { type: String, index: true }, message: String, createdAt: String, read: Boolean }, { strict: false });
const UserModel = mongoose.models.User || mongoose.model('User', userSchema);
const ComplaintModel = mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema);
const NotificationModel = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
let databaseReady = false;

async function connectDatabase() {
  if (!process.env.MONGODB_URI || /<|actual_username|actual_password|YOUR_USERNAME|YOUR_PASSWORD/i.test(process.env.MONGODB_URI)) throw new Error('MONGODB_URI is missing or still contains a placeholder. Update server/.env with your MongoDB Atlas username and rotated password.');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const [storedUsers, storedComplaints, storedNotifications] = await Promise.all([UserModel.find().lean(), ComplaintModel.find().lean(), NotificationModel.find().lean()]);
  if (storedUsers.length === 0) await UserModel.insertMany(users);
  else users = storedUsers;
  if (storedComplaints.length === 0) await ComplaintModel.insertMany(complaints);
  else complaints = storedComplaints;
  notifications = storedNotifications;
  databaseReady = true;
}

function persistUser(user) { return UserModel.replaceOne({ id: user.id }, user, { upsert: true }); }
function persistComplaint(complaint) { return ComplaintModel.replaceOne({ id: complaint.id }, complaint, { upsert: true }); }
function persistNotification(notification) { return NotificationModel.replaceOne({ id: notification.id }, notification, { upsert: true }); }

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: CLIENT_ORIGIN, credentials: true } });
app.use(helmet());
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(morgan('tiny'));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype)) });
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7' });
const submissionLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-7' });

function publicUser(user) { return { id: user.id, name: user.name, email: user.email, role: user.role, department: user.department }; }
function tokenFor(user) { return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '8h' }); }
function currentUser(req) { return users.find((user) => user.id === req.auth?.sub); }
function requireAuth(req, res, next) { try { req.auth = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), JWT_SECRET); next(); } catch { res.status(401).json({ message: 'Authentication required' }); } }
function requireRole(...roles) { return (req, res, next) => roles.includes(req.auth.role) ? next() : res.status(403).json({ message: 'This role cannot perform that action' }); }
function validate(req, res, next) { const errors = validationResult(req); return errors.isEmpty() ? next() : res.status(400).json({ message: errors.array()[0].msg }); }
function classify(title, description) { const text = `${title} ${description}`.toLowerCase(); const category = text.includes('wifi') || text.includes('internet') || text.includes('network') ? 'IT / Wi-Fi' : text.includes('hostel') || text.includes('room') ? 'Hostel' : text.includes('clean') || text.includes('garbage') ? 'Cleanliness' : text.includes('bus') || text.includes('transport') ? 'Transportation' : text.includes('class') || text.includes('exam') ? 'Academics' : 'Infrastructure'; const priority = /(danger|unsafe|fire|urgent|leak|critical)/.test(text) ? 'High' : 'Medium'; return { category, priority, summary: `${title.trim()} reported for ${category}.` }; }
function canAccessComplaint(req, complaint) { const user = currentUser(req); return Boolean(user && (user.role === 'admin' || (user.role === 'student' && complaint.createdBy === user.id) || (user.role === 'staff' && complaint.category === user.department))); }
function emitComplaintEvent(event, complaint) { users.filter((user) => user.role === 'admin' || user.id === complaint.createdBy || (user.role === 'staff' && user.department === complaint.category)).forEach((user) => io.to(`user:${user.id}`).emit(event, complaint)); }
function notify(complaint, message) { const recipientIds = users.filter((user) => user.role === 'admin' || user.id === complaint.createdBy || (user.role === 'staff' && user.department === complaint.category)).map((user) => user.id); recipientIds.forEach((recipientId) => { const notification = { id: crypto.randomUUID(), complaintId: complaint.id, recipientId, message, createdAt: new Date().toISOString(), read: false }; notifications.unshift(notification); void persistNotification(notification); io.to(`user:${recipientId}`).emit('notification:new', notification); }); }

app.get('/api/health', (_req, res) => res.status(databaseReady ? 200 : 503).json({ ok: databaseReady, mode: databaseReady ? 'mongodb' : 'connecting', timestamp: new Date().toISOString() }));
app.post('/api/auth/login', authLimit, [body('email').isEmail().normalizeEmail(), body('password').isLength({ min: 8 })], validate, async (req, res) => { const user = users.find((item) => item.email === req.body.email); if (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ message: 'Invalid email or password' }); res.json({ token: tokenFor(user), user: publicUser(user) }); });
app.post('/api/auth/register', authLimit, [body('name').trim().isLength({ min: 2 }), body('email').isEmail().normalizeEmail(), body('password').isLength({ min: 8 })], validate, async (req, res) => { if (users.some((user) => user.email === req.body.email)) return res.status(409).json({ message: 'An account already exists for this email' }); const user = { id: `u-${crypto.randomUUID()}`, name: req.body.name, email: req.body.email, role: 'student', department: null, password: await bcrypt.hash(req.body.password, 12) }; users.push(user); await persistUser(user); res.status(201).json({ token: tokenFor(user), user: publicUser(user) }); });
app.get('/api/auth/me', requireAuth, (req, res) => { const user = currentUser(req); user ? res.json({ user: publicUser(user) }) : res.status(401).json({ message: 'User not found' }); });

app.get('/api/complaints', requireAuth, (req, res) => { let result = complaints; if (req.auth.role === 'student') result = result.filter((item) => item.createdBy === req.auth.sub); if (req.auth.role === 'staff') result = result.filter((item) => item.category === currentUser(req).department); res.json({ complaints: result }); });
app.get('/api/complaints/:id', requireAuth, param('id').trim().notEmpty(), validate, (req, res) => { const complaint = complaints.find((item) => item.id === req.params.id); if (!complaint) return res.status(404).json({ message: 'Complaint not found' }); if (!canAccessComplaint(req, complaint)) return res.status(403).json({ message: 'You cannot access this complaint' }); res.json({ complaint }); });
app.post('/api/complaints', requireAuth, requireRole('student'), submissionLimit, upload.single('attachment'), [body('title').trim().isLength({ min: 8, max: 120 }), body('description').trim().isLength({ min: 20, max: 2000 }), body('location').trim().isLength({ min: 2 }), body('category').optional().isIn(departments)], validate, async (req, res) => { const ai = classify(req.body.title, req.body.description); const complaint = { id: `CV-${1043 + complaints.length}`, title: req.body.title, description: req.body.description, location: req.body.location, category: req.body.category || ai.category, priority: ai.priority, summary: ai.summary, status: 'Submitted', createdBy: req.auth.sub, assignee: 'Department queue', attachment: req.file ? { name: req.file.originalname, type: req.file.mimetype, size: req.file.size } : null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), comments: [], timeline: [{ status: 'Submitted', at: new Date().toISOString() }] }; complaints.unshift(complaint); await persistComplaint(complaint); notify(complaint, `New complaint ${complaint.id} submitted to ${complaint.category}.`); emitComplaintEvent('complaint:created', complaint); res.status(201).json({ complaint }); });
app.patch('/api/complaints/:id/status', requireAuth, requireRole('staff', 'admin'), [param('id').trim().notEmpty(), body('status').isIn(statuses)], validate, async (req, res) => { const complaint = complaints.find((item) => item.id === req.params.id); if (!complaint) return res.status(404).json({ message: 'Complaint not found' }); if (req.auth.role === 'staff' && complaint.category !== currentUser(req).department) return res.status(403).json({ message: 'Complaint belongs to another department' }); complaint.status = req.body.status; complaint.updatedAt = new Date().toISOString(); complaint.timeline.push({ status: complaint.status, at: complaint.updatedAt }); await persistComplaint(complaint); notify(complaint, `${complaint.id} moved to ${complaint.status}.`); emitComplaintEvent('complaint:updated', complaint); res.json({ complaint }); });
app.post('/api/complaints/:id/comments', requireAuth, [param('id').trim().notEmpty(), body('text').trim().isLength({ min: 2, max: 500 })], validate, async (req, res) => { const complaint = complaints.find((item) => item.id === req.params.id); if (!complaint) return res.status(404).json({ message: 'Complaint not found' }); if (!canAccessComplaint(req, complaint)) return res.status(403).json({ message: 'You cannot comment on this complaint' }); const comment = { id: crypto.randomUUID(), author: currentUser(req).name, text: req.body.text, createdAt: new Date().toISOString() }; complaint.comments.push(comment); complaint.updatedAt = comment.createdAt; await persistComplaint(complaint); io.to(`user:${complaint.createdBy}`).emit('comment:created', { complaintId: complaint.id, comment }); res.status(201).json({ comment }); });
app.get('/api/notifications', requireAuth, (req, res) => res.json({ notifications: notifications.filter((item) => item.recipientId === req.auth.sub) }));
app.patch('/api/notifications/read', requireAuth, async (req, res) => { notifications.filter((item) => item.recipientId === req.auth.sub).forEach((item) => { item.read = true; }); await NotificationModel.updateMany({ recipientId: req.auth.sub }, { $set: { read: true } }); res.json({ ok: true }); });
app.get('/api/admin/analytics', requireAuth, requireRole('admin'), (_req, res) => { const byDepartment = departments.map((department) => ({ department, total: complaints.filter((item) => item.category === department).length, open: complaints.filter((item) => item.category === department && !['Resolved', 'Closed'].includes(item.status)).length })); const byStatus = statuses.map((status) => ({ status, value: complaints.filter((item) => item.status === status).length })).filter((item) => item.value); res.json({ analytics: { total: complaints.length, open: complaints.filter((item) => !['Resolved', 'Closed'].includes(item.status)).length, critical: complaints.filter((item) => priorityWeights[item.priority] >= 4).length, resolutionRate: Math.round((complaints.filter((item) => item.status === 'Resolved' || item.status === 'Closed').length / complaints.length) * 100), byDepartment, byStatus } }); });

io.use((socket, next) => { try { const authToken = socket.handshake.auth?.token; socket.user = jwt.verify(authToken, JWT_SECRET); next(); } catch { next(new Error('Authentication required')); } });
io.on('connection', (socket) => { socket.join(`user:${socket.user.sub}`); socket.emit('system:ready', { message: 'Live complaint updates connected' }); });
setInterval(() => { const threshold = Date.now() - 1000 * 60 * 60 * 24; complaints.filter((item) => !['Resolved', 'Closed', 'Escalated'].includes(item.status) && Date.parse(item.updatedAt) < threshold).forEach(async (item) => { item.status = 'Escalated'; item.updatedAt = new Date().toISOString(); item.timeline.push({ status: 'Escalated', at: item.updatedAt }); await persistComplaint(item); notify(item, `${item.id} was escalated after its SLA window.`); emitComplaintEvent('complaint:updated', item); }); }, 60 * 1000);

const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => req.path.startsWith('/api') ? next() : res.sendFile(path.join(clientDist, 'index.html')));
connectDatabase().then(() => httpServer.listen(PORT, () => console.log(`Campus Voice API connected to MongoDB and listening on http://localhost:${PORT}`))).catch((error) => { console.error(`MongoDB connection failed: ${error.message}`); process.exit(1); });
process.on('SIGTERM', async () => { await mongoose.disconnect(); httpServer.close(() => process.exit(0)); });
process.on('SIGINT', async () => { await mongoose.disconnect(); httpServer.close(() => process.exit(0)); });
