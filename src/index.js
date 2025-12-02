require('dotenv').config(); // 1. Nạp biến môi trường từ file .env

const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs'); 
const http = require('http');
const { Server } = require('socket.io');
const Stripe = require('stripe');

// 2. Lấy Key từ biến môi trường (An toàn hơn)
const stripe = Stripe(process.env.STRIPE_SECRET_KEY); 

const app = express();
const prisma = new PrismaClient();
const PORT = 4000;

app.use(express.json());
app.use(cors());

// --- CẤU HÌNH SOCKET.IO ---
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

io.on('connection', (socket) => {
  console.log('⚡ Client connected:', socket.id);

  socket.on('join_project', (projectId) => {
    socket.join(`project-${projectId}`);
    console.log(`User ${socket.id} joined room project-${projectId}`);
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected', socket.id);
  });
});

// --- API TEST ---
app.get('/', (req, res) => res.send('Backend is running on port 4000!'));

// --- API: Lấy danh sách Users ---
app.get('/users', async (req, res) => {
  try {
    const users = await prisma.users.findMany();
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Đăng ký User mới ---
app.post('/register', async (req, res) => {
  const { fullName, email, password, role } = req.body;
  try {
    const existingUser = await prisma.users.findUnique({ where: { Email: email } });
    if (existingUser) return res.status(400).json({ error: "Email này đã được sử dụng!" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await prisma.users.create({
      data: {
        FullName: fullName,
        Email: email,
        PasswordHash: hashedPassword,
        Role: role || 'CLIENT',
        AvatarURL: 'https://via.placeholder.com/150'
      }
    });
    res.json({ message: "Đăng ký thành công!", user: newUser });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Lấy danh sách Dự án (Có lọc theo UserID) ---
app.get('/projects', async (req, res) => {
  const { userId } = req.query;
  try {
    const whereCondition = userId ? { ClientID: parseInt(userId) } : {};
    const projects = await prisma.projects.findMany({
      where: whereCondition,
      include: { Tasks: true }
    });
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Tạo Dự án mới ---
app.post('/projects', async (req, res) => {
  const { title, description, budget, clientId } = req.body;
  try {
    const newProject = await prisma.projects.create({
      data: {
        Title: title,
        Description: description || '',
        Budget: parseFloat(budget),
        Status: 'OPEN',
        ClientID: parseInt(clientId),
        Tasks: {
          create: [
            { Title: 'Khảo sát yêu cầu', Status: 'TODO', Position: 1 },
            { Title: 'Thiết kế giao diện', Status: 'TODO', Position: 2 },
            { Title: 'Setup Database', Status: 'DOING', Position: 3 }
          ]
        }
      },
      include: { Tasks: true }
    });
    res.json(newProject);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Xóa Dự án ---
app.delete('/projects/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await prisma.projects.delete({ where: { ProjectID: parseInt(id) } });
    res.json({ message: "Đã xóa dự án thành công" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Chi tiết Dự án ---
app.get('/projects/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const project = await prisma.projects.findUnique({
      where: { ProjectID: parseInt(id) },
      include: { Tasks: { orderBy: { Position: 'asc' } } }
    });
    if (!project) return res.status(404).json({ error: "Not found" });
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Tạo Task (Realtime) ---
app.post('/tasks', async (req, res) => {
  const { projectId, title, status } = req.body;
  try {
    const newTask = await prisma.tasks.create({
      data: { ProjectID: projectId, Title: title, Status: status || 'TODO', Position: 0 }
    });
    io.to(`project-${projectId}`).emit('receive_update');
    res.json(newTask);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Update Task (Realtime) ---
app.put('/tasks/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    const updatedTask = await prisma.tasks.update({
      where: { TaskID: parseInt(id) },
      data: { Status: status }
    });
    io.to(`project-${updatedTask.ProjectID}`).emit('receive_update');
    res.json(updatedTask);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API: Xóa Task (Realtime) ---
app.delete('/tasks/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const deletedTask = await prisma.tasks.delete({ where: { TaskID: parseInt(id) } });
    io.to(`project-${deletedTask.ProjectID}`).emit('receive_update');
    res.json({ message: "Deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- API PAYMENT: Tạo Intent (Đã kiểm tra tiền) ---
app.post('/create-payment-intent', async (req, res) => {
  const { amount, projectId } = req.body;
  try {
    let safeAmount = Math.round(Number(amount)); 
    if (safeAmount > 999999) return res.status(400).json({ error: "Số tiền quá lớn" });

    const amountInCents = safeAmount * 100;
    if (amountInCents < 50) return res.status(400).json({ error: "Số tiền quá nhỏ" });

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents, 
      currency: 'usd',
      metadata: { projectId: projectId.toString() } 
    });
    res.json({ clientSecret: paymentIntent.client_secret });
  } catch (error) {
    console.error("Stripe Error:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- API PAYMENT: Xác nhận thành công ---
app.post('/payments/success', async (req, res) => {
  const { projectId, amount } = req.body;
  try {
    await prisma.transactions.create({
      data: {
        ProjectID: parseInt(projectId),
        PayerID: 1, // Nên lấy từ req.body nếu có
        Amount: parseFloat(amount),
        Status: 'HELD_IN_ESCROW',
        StripePaymentID: 'demo_id'
      }
    });
    await prisma.projects.update({
      where: { ProjectID: parseInt(projectId) },
      data: { Status: 'IN_PROGRESS' }
    });
    io.to(`project-${projectId}`).emit('receive_update');
    res.json({ message: "Success" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- KHỞI ĐỘNG SERVER ---
server.listen(PORT, () => {
  console.log(`🔥 Server Socket running at: http://localhost:${PORT}`);
});