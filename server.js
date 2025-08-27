const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const streamifier = require('streamifier');
const PDFDocument = require('pdfkit');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');

const app = express();

// --- Middleware ---
app.use(express.json());
app.use(cookieParser());
app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true
}));

// --- Environment Variables (Important for production) ---
const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key';
const REFRESH_SECRET = process.env.REFRESH_SECRET || 'your-refresh-secret';
const MONGODB_URI = process.env.MONGODB_URI;
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY;
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET;
const EMAIL_HOST = process.env.EMAIL_HOST;
const EMAIL_PORT = process.env.EMAIL_PORT || 587;
const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;

// --- MongoDB Connection ---
mongoose
  .connect(
    MONGODB_URI || "mongodb+srv://demonbose3:Bose14072005@collegeprojects.0usnh.mongodb.net/demo-database?retryWrites=true&w=majority&appName=CollegeProjects"
  )
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

// --- Cloudinary Configuration ---
cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET
});

// --- Email Configuration ---
const transporter = nodemailer.createTransport({
  host: EMAIL_HOST,
  port: EMAIL_PORT,
  secure: false, // Use 'true' if port is 465
  auth: {
    user: EMAIL_USER,
    pass: EMAIL_PASS
  }
});

// --- Multer Configuration for file uploads ---
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// ======================= MODELS =======================

// User Model: Base schema for all user roles
const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  role: { type: String, enum: ["admin", "doctor", "patient", "staff"], default: "patient" },
  phone: String,
  address: String,
  gender: { type: String, enum: ["male", "female", "other"] },
  dob: Date,
  resetPasswordToken: String,
  resetPasswordExpires: Date
}, { timestamps: true });

// Patient Model: Extends user with medical-specific info
const patientSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  medicalHistory: [String],
  reports: [{ type: mongoose.Schema.Types.ObjectId, ref: "Report" }]
}, { timestamps: true });

// Doctor Model: Extends user with doctor-specific info
const doctorSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  specialization: { type: String, required: true },
  experience: { type: Number, required: true },
  availability: [String] // e.g., ["Monday 9-17", "Tuesday 9-17"]
}, { timestamps: true });

// Appointment Model: Manages appointments between patients and doctors
const appointmentSchema = new mongoose.Schema({
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
  date: { type: Date, required: true },
  time: String,
  reason: String,
  status: { type: String, enum: ["pending", "approved", "rejected", "completed"], default: "pending" },
  notes: String
}, { timestamps: true });

// Billing Model: Manages financial records
const billingSchema = new mongoose.Schema({
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true },
  services: [String],
  amount: { type: Number, required: true },
  date: { type: Date, default: Date.now },
  status: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
  description: String
}, { timestamps: true });

// Report Model: Stores links to patient medical reports
const reportSchema = new mongoose.Schema({
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: "Patient", required: true },
  fileUrl: { type: String, required: true },
  fileName: String,
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  uploadedAt: { type: Date, default: Date.now },
  reportType: String
}, { timestamps: true });

// Refresh Token Model: Manages long-lived JWT refresh tokens
const refreshTokenSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  token: { type: String, required: true },
  expiresAt: { type: Date, required: true }
}, { timestamps: true });

// Create models
const User = mongoose.model('User', userSchema);
const Patient = mongoose.model('Patient', patientSchema);
const Doctor = mongoose.model('Doctor', doctorSchema);
const Appointment = mongoose.model('Appointment', appointmentSchema);
const Billing = mongoose.model('Billing', billingSchema);
const Report = mongoose.model('Report', reportSchema);
const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);

// ======================= MIDDLEWARE =======================

// Auth Middleware: Verifies JWT token and attaches user to the request
const authMiddleware = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'No token provided' } });
    }
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId).select('-password');
    if (!user) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
    }
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
  }
};

// Role Middleware: Checks if the user's role is in the allowed roles
const roleMiddleware = (roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
    }
    next();
  };
};

// Error Handler Middleware: Catches and formats common errors
const errorHandler = (err, req, res, next) => {
  console.error(err.stack);
  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: err.message } });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid resource ID' } });
  }
  if (err.code === 11000) {
    return res.status(400).json({ success: false, error: { code: 'DUPLICATE_ENTRY', message: 'Resource already exists' } });
  }
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};

// ======================= UTILITY FUNCTIONS =======================

// Generate JWT tokens
const generateTokens = (userId) => {
  const accessToken = jwt.sign({ userId }, JWT_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign({ userId }, REFRESH_SECRET, { expiresIn: '7d' });
  return { accessToken, refreshToken };
};

// Send email function
const sendEmail = async (to, subject, html) => {
  try {
    await transporter.sendMail({ from: EMAIL_USER, to, subject, html });
  } catch (error) {
    console.error('Email send error:', error);
  }
};

// Upload to Cloudinary
const uploadToCloudinary = (buffer, folder = 'hospital-reports') => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream({ folder }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
};

// ======================= CONTROLLERS =======================

// Auth Controller
const authController = {
  register: async (req, res) => {
    try {
      const { name, email, password, role = 'patient', specialization, experience, availability, phone, address, gender, dob } = req.body;
      if (role !== 'patient' && req.user?.role !== 'admin') {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only admins can create non-patient accounts' } });
      }
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ success: false, error: { code: 'USER_EXISTS', message: 'User already exists with this email' } });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const user = new User({ name, email, password: hashedPassword, role, phone, address, gender, dob });
      await user.save();
      if (role === 'patient') {
        await new Patient({ userId: user._id }).save();
      } else if (role === 'doctor') {
        await new Doctor({ userId: user._id, specialization: specialization || 'General', experience: experience || 0, availability: availability || [] }).save();
      }
      const { accessToken, refreshToken } = generateTokens(user._id);
      await new RefreshToken({ userId: user._id, token: refreshToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) }).save();
      res.cookie('refreshToken', refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 7 * 24 * 60 * 60 * 1000 });
      res.status(201).json({ success: true, data: { user: { ...user.toObject(), password: undefined }, accessToken } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  login: async (req, res) => {
    try {
      const { email, password } = req.body;
      const user = await User.findOne({ email });
      if (!user || !await bcrypt.compare(password, user.password)) {
        return res.status(401).json({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
      }
      const { accessToken, refreshToken } = generateTokens(user._id);
      await new RefreshToken({ userId: user._id, token: refreshToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) }).save();
      res.cookie('refreshToken', refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 7 * 24 * 60 * 60 * 1000 });
      res.json({ success: true, data: { user: { ...user.toObject(), password: undefined }, accessToken } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  refresh: async (req, res) => {
    try {
      const { refreshToken } = req.cookies;
      if (!refreshToken) {
        return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'No refresh token provided' } });
      }
      const decoded = jwt.verify(refreshToken, REFRESH_SECRET);
      const tokenDoc = await RefreshToken.findOne({ token: refreshToken, userId: decoded.userId });
      if (!tokenDoc || tokenDoc.expiresAt < new Date()) {
        await RefreshToken.deleteOne({ token: refreshToken });
        return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid or expired refresh token' } });
      }
      const user = await User.findById(decoded.userId).select('-password');
      if (!user) {
        await RefreshToken.deleteOne({ token: refreshToken });
        return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid user for this token' } });
      }
      const { accessToken, refreshToken: newRefreshToken } = generateTokens(user._id);
      await RefreshToken.findByIdAndUpdate(tokenDoc._id, { token: newRefreshToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) });
      res.cookie('refreshToken', newRefreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 7 * 24 * 60 * 60 * 1000 });
      res.json({ success: true, data: { user, accessToken } });
    } catch (error) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid refresh token' } });
    }
  },
  logout: async (req, res) => {
    try {
      const { refreshToken } = req.cookies;
      if (refreshToken) {
        await RefreshToken.deleteOne({ token: refreshToken });
      }
      res.clearCookie('refreshToken');
      res.json({ success: true, data: { message: 'Logged out successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  me: async (req, res) => {
    try {
      let userData = { ...req.user.toObject() };
      if (req.user.role === 'patient') {
        const patient = await Patient.findOne({ userId: req.user._id }).populate('reports');
        userData.patientInfo = patient;
      } else if (req.user.role === 'doctor') {
        const doctor = await Doctor.findOne({ userId: req.user._id });
        userData.doctorInfo = doctor;
      }
      res.json({ success: true, data: { user: userData } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  forgotPassword: async (req, res) => {
    try {
      const { email } = req.body;
      const user = await User.findOne({ email });
      if (!user) {
        return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      }
      const resetToken = crypto.randomBytes(32).toString('hex');
      user.resetPasswordToken = resetToken;
      user.resetPasswordExpires = Date.now() + 3600000;
      await user.save();
      const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;
      await sendEmail(user.email, 'Password Reset Request', `<h2>Password Reset Request</h2><p>Click the link below to reset your password:</p><a href="${resetUrl}">Reset Password</a><p>This link will expire in 1 hour.</p>`);
      res.json({ success: true, data: { message: 'Password reset email sent' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  resetPassword: async (req, res) => {
    try {
      const { token, password } = req.body;
      const user = await User.findOne({ resetPasswordToken: token, resetPasswordExpires: { $gt: Date.now() } });
      if (!user) {
        return res.status(400).json({ success: false, error: { code: 'INVALID_TOKEN', message: 'Invalid or expired reset token' } });
      }
      user.password = await bcrypt.hash(password, 12);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
      res.json({ success: true, data: { message: 'Password reset successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// User Controller
const userController = {
  getUsers: async (req, res) => {
    try {
      const { page = 1, limit = 10, search = '', role } = req.query;
      const skip = (page - 1) * limit;
      const query = {};
      if (search) {
        query.$or = [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }];
      }
      if (role) query.role = role;
      const users = await User.find(query).select('-password').skip(skip).limit(parseInt(limit)).sort({ createdAt: -1 });
      const total = await User.countDocuments(query);
      res.json({ success: true, data: { users, pagination: { current: parseInt(page), pages: Math.ceil(total / limit), total } } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getUserById: async (req, res) => {
    try {
      const user = await User.findById(req.params.id).select('-password');
      if (!user) {
        return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      }
      res.json({ success: true, data: { user } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  createUser: async (req, res) => {
    try {
      const { name, email, password, role, phone, address, gender, dob, specialization, experience, availability } = req.body;
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ success: false, error: { code: 'USER_EXISTS', message: 'User already exists' } });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const user = new User({ name, email, password: hashedPassword, role, phone, address, gender, dob });
      await user.save();
      if (role === 'patient') {
        await new Patient({ userId: user._id }).save();
      } else if (role === 'doctor') {
        await new Doctor({ userId: user._id, specialization, experience, availability }).save();
      }
      res.status(201).json({ success: true, data: { user: { ...user.toObject(), password: undefined } } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  updateUser: async (req, res) => {
    try {
      const { password, ...updateData } = req.body;
      if (req.user.role !== 'admin' && req.user._id.toString() !== req.params.id) {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only update your own profile' } });
      }
      if (password) {
        updateData.password = await bcrypt.hash(password, 12);
      }
      const user = await User.findByIdAndUpdate(req.params.id, updateData, { new: true }).select('-password');
      if (!user) {
        return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      }
      res.json({ success: true, data: { user } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deleteUser: async (req, res) => {
    try {
      const user = await User.findByIdAndDelete(req.params.id);
      if (!user) {
        return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      }
      if (user.role === 'patient') {
        await Patient.deleteOne({ userId: user._id });
      } else if (user.role === 'doctor') {
        await Doctor.deleteOne({ userId: user._id });
      }
      res.json({ success: true, data: { message: 'User deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// Patient Controller
const patientController = {
  getPatients: async (req, res) => {
    try {
      const { page = 1, limit = 10, search = '', sort = '-createdAt' } = req.query;
      const skip = (page - 1) * limit;
      let query = {};
      if (search) {
        const users = await User.find({ $or: [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }], role: 'patient' }).select('_id');
        query.userId = { $in: users.map(u => u._id) };
      }
      const patients = await Patient.find(query).populate('userId', '-password').populate('reports').skip(skip).limit(parseInt(limit)).sort(sort);
      const total = await Patient.countDocuments(query);
      res.json({ success: true, data: { patients, pagination: { current: parseInt(page), pages: Math.ceil(total / limit), total } } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getPatientById: async (req, res) => {
    try {
      const patient = await Patient.findById(req.params.id).populate('userId', '-password').populate('reports');
      if (!patient) {
        return res.status(404).json({ success: false, error: { code: 'PATIENT_NOT_FOUND', message: 'Patient not found' } });
      }
      res.json({ success: true, data: { patient } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  updatePatient: async (req, res) => {
    try {
      const patient = await Patient.findByIdAndUpdate(req.params.id, req.body, { new: true }).populate('userId', '-password').populate('reports');
      if (!patient) {
        return res.status(404).json({ success: false, error: { code: 'PATIENT_NOT_FOUND', message: 'Patient not found' } });
      }
      res.json({ success: true, data: { patient } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deletePatient: async (req, res) => {
    try {
      const patient = await Patient.findByIdAndDelete(req.params.id);
      if (!patient) {
        return res.status(404).json({ success: false, error: { code: 'PATIENT_NOT_FOUND', message: 'Patient not found' } });
      }
      await Report.deleteMany({ patientId: patient._id });
      await Appointment.deleteMany({ patientId: patient._id });
      await Billing.deleteMany({ patientId: patient._id });
      res.json({ success: true, data: { message: 'Patient deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// Doctor Controller
const doctorController = {
  getDoctors: async (req, res) => {
    try {
      const { page = 1, limit = 10, search = '' } = req.query;
      const skip = (page - 1) * limit;
      let query = {};
      if (search) {
        const users = await User.find({ $or: [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }], role: 'doctor' }).select('_id');
        query.userId = { $in: users.map(u => u._id) };
      }
      const doctors = await Doctor.find(query).populate('userId', '-password').skip(skip).limit(parseInt(limit)).sort({ createdAt: -1 });
      const total = await Doctor.countDocuments(query);
      res.json({ success: true, data: { doctors, pagination: { current: parseInt(page), pages: Math.ceil(total / limit), total } } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getDoctorById: async (req, res) => {
    try {
      const doctor = await Doctor.findById(req.params.id).populate('userId', '-password');
      if (!doctor) {
        return res.status(404).json({ success: false, error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' } });
      }
      res.json({ success: true, data: { doctor } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  updateDoctor: async (req, res) => {
    try {
      const doctor = await Doctor.findByIdAndUpdate(req.params.id, req.body, { new: true }).populate('userId', '-password');
      if (!doctor) {
        return res.status(404).json({ success: false, error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' } });
      }
      res.json({ success: true, data: { doctor } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deleteDoctor: async (req, res) => {
    try {
      const doctor = await Doctor.findByIdAndDelete(req.params.id);
      if (!doctor) {
        return res.status(404).json({ success: false, error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' } });
      }
      res.json({ success: true, data: { message: 'Doctor deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// Appointment Controller
const appointmentController = {
  createAppointment: async (req, res) => {
    try {
      const { patientId, doctorId, date, time, reason } = req.body;
      const appointment = new Appointment({ patientId, doctorId, date, time, reason });
      await appointment.save();
      res.status(201).json({ success: true, data: { appointment } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getAppointments: async (req, res) => {
    try {
      const { patientId, doctorId, status, page = 1, limit = 10 } = req.query;
      const skip = (page - 1) * limit;
      const query = {};
      if (patientId) query.patientId = patientId;
      if (doctorId) query.doctorId = doctorId;
      if (status) query.status = status;
      if (req.user.role === 'patient') {
        const patient = await Patient.findOne({ userId: req.user._id });
        query.patientId = patient._id;
      } else if (req.user.role === 'doctor') {
        const doctor = await Doctor.findOne({ userId: req.user._id });
        query.doctorId = doctor._id;
      }
      const appointments = await Appointment.find(query).populate('patientId').populate('doctorId').skip(skip).limit(parseInt(limit)).sort('-date');
      const total = await Appointment.countDocuments(query);
      res.json({ success: true, data: { appointments, pagination: { current: parseInt(page), pages: Math.ceil(total / limit), total } } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getAppointmentById: async (req, res) => {
    try {
      const appointment = await Appointment.findById(req.params.id).populate('patientId').populate('doctorId');
      if (!appointment) {
        return res.status(404).json({ success: false, error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' } });
      }
      if (req.user.role === 'patient' && appointment.patientId.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only view your own appointments' } });
      }
      if (req.user.role === 'doctor' && appointment.doctorId.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only view your own appointments' } });
      }
      res.json({ success: true, data: { appointment } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  updateAppointment: async (req, res) => {
    try {
      const { status, notes } = req.body;
      const appointment = await Appointment.findById(req.params.id);
      if (!appointment) {
        return res.status(404).json({ success: false, error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' } });
      }
      if (req.user.role === 'patient' && req.body.status && req.body.status !== 'rejected') {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Patients can only reject/cancel appointments' } });
      }
      if (req.user.role === 'doctor') {
        const doctor = await Doctor.findOne({ userId: req.user._id });
        if (appointment.doctorId.toString() !== doctor._id.toString()) {
          return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only update your own appointments' } });
        }
      }
      const updatedAppointment = await Appointment.findByIdAndUpdate(req.params.id, { status, notes }, { new: true }).populate('patientId').populate('doctorId');
      res.json({ success: true, data: { appointment: updatedAppointment } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deleteAppointment: async (req, res) => {
    try {
      const appointment = await Appointment.findByIdAndDelete(req.params.id);
      if (!appointment) {
        return res.status(404).json({ success: false, error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' } });
      }
      res.json({ success: true, data: { message: 'Appointment deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// Billing Controller
const billingController = {
  createBilling: async (req, res) => {
    try {
      const { patientId, services, amount, description } = req.body;
      const billing = new Billing({ patientId, services, amount, description });
      await billing.save();
      res.status(201).json({ success: true, data: { billing } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getBillings: async (req, res) => {
    try {
      const query = {};
      if (req.user.role === 'patient') {
        const patient = await Patient.findOne({ userId: req.user._id });
        query.patientId = patient._id;
      }
      const billings = await Billing.find(query).populate('patientId');
      res.json({ success: true, data: { billings } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getBillingById: async (req, res) => {
    try {
      const billing = await Billing.findById(req.params.id).populate('patientId');
      if (!billing) {
        return res.status(404).json({ success: false, error: { code: 'BILLING_NOT_FOUND', message: 'Billing record not found' } });
      }
      if (req.user.role === 'patient' && billing.patientId.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only view your own billing records' } });
      }
      res.json({ success: true, data: { billing } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  updateBilling: async (req, res) => {
    try {
      const billing = await Billing.findByIdAndUpdate(req.params.id, req.body, { new: true });
      if (!billing) {
        return res.status(404).json({ success: false, error: { code: 'BILLING_NOT_FOUND', message: 'Billing record not found' } });
      }
      res.json({ success: true, data: { billing } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deleteBilling: async (req, res) => {
    try {
      const billing = await Billing.findByIdAndDelete(req.params.id);
      if (!billing) {
        return res.status(404).json({ success: false, error: { code: 'BILLING_NOT_FOUND', message: 'Billing record not found' } });
      }
      res.json({ success: true, data: { message: 'Billing record deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// Report Controller
const reportController = {
  uploadReport: async (req, res) => {
    try {
      const { patientId, reportType, fileName } = req.body;
      if (!req.file) {
        return res.status(400).json({ success: false, error: { code: 'NO_FILE', message: 'No file uploaded' } });
      }
      const patient = await Patient.findById(patientId);
      if (!patient) {
        return res.status(404).json({ success: false, error: { code: 'PATIENT_NOT_FOUND', message: 'Patient not found' } });
      }
      const result = await uploadToCloudinary(req.file.buffer);
      const report = new Report({
        patientId,
        fileUrl: result.secure_url,
        fileName: fileName || req.file.originalname,
        uploadedBy: req.user._id,
        reportType
      });
      await report.save();
      await Patient.findByIdAndUpdate(patientId, { $push: { reports: report._id } });
      res.status(201).json({ success: true, data: { report } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getReports: async (req, res) => {
    try {
      const { patientId } = req.query;
      const query = {};
      if (patientId) {
        query.patientId = patientId;
      }
      if (req.user.role === 'patient') {
        const patient = await Patient.findOne({ userId: req.user._id });
        query.patientId = patient._id;
      }
      const reports = await Report.find(query).populate('uploadedBy', 'name role');
      res.json({ success: true, data: { reports } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  getReportById: async (req, res) => {
    try {
      const report = await Report.findById(req.params.id).populate('patientId').populate('uploadedBy', 'name role');
      if (!report) {
        return res.status(404).json({ success: false, error: { code: 'REPORT_NOT_FOUND', message: 'Report not found' } });
      }
      if (req.user.role === 'patient' && report.patientId.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You can only view your own reports' } });
      }
      res.json({ success: true, data: { report } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  },
  deleteReport: async (req, res) => {
    try {
      const report = await Report.findByIdAndDelete(req.params.id);
      if (!report) {
        return res.status(404).json({ success: false, error: { code: 'REPORT_NOT_FOUND', message: 'Report not found' } });
      }
      await Patient.updateOne({ _id: report.patientId }, { $pull: { reports: report._id } });
      res.json({ success: true, data: { message: 'Report deleted successfully' } });
    } catch (error) {
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
};

// ======================= ROUTES =======================

// --- Auth Routes ---
app.post('/api/auth/register', authController.register);
app.post('/api/auth/login', authController.login);
app.post('/api/auth/refresh', authController.refresh);
app.post('/api/auth/logout', authMiddleware, authController.logout);
app.get('/api/auth/me', authMiddleware, authController.me);
app.post('/api/auth/forgot-password', authController.forgotPassword);
app.post('/api/auth/reset-password', authController.resetPassword);

// --- User Routes (Admin/Staff only for most) ---
app.post('/api/users', authMiddleware, roleMiddleware(['admin']), userController.createUser);
app.get('/api/users', authMiddleware, roleMiddleware(['admin', 'staff']), userController.getUsers);
app.get('/api/users/:id', authMiddleware, roleMiddleware(['admin', 'staff']), userController.getUserById);
app.patch('/api/users/:id', authMiddleware, userController.updateUser); // User can update own profile
app.delete('/api/users/:id', authMiddleware, roleMiddleware(['admin']), userController.deleteUser);

// --- Patient Routes (Admin/Doctor/Staff only) ---
app.get('/api/patients', authMiddleware, roleMiddleware(['admin', 'doctor', 'staff']), patientController.getPatients);
app.get('/api/patients/:id', authMiddleware, roleMiddleware(['admin', 'doctor', 'staff']), patientController.getPatientById);
app.patch('/api/patients/:id', authMiddleware, roleMiddleware(['admin', 'staff']), patientController.updatePatient);
app.delete('/api/patients/:id', authMiddleware, roleMiddleware(['admin']), patientController.deletePatient);

// --- Doctor Routes (Public for view, restricted for modification) ---
app.get('/api/doctors', authMiddleware, roleMiddleware(['admin', 'patient', 'staff']), doctorController.getDoctors);
app.get('/api/doctors/:id', authMiddleware, roleMiddleware(['admin', 'patient', 'staff']), doctorController.getDoctorById);
app.patch('/api/doctors/:id', authMiddleware, roleMiddleware(['admin', 'staff']), doctorController.updateDoctor);
app.delete('/api/doctors/:id', authMiddleware, roleMiddleware(['admin']), doctorController.deleteDoctor);

// --- Appointment Routes (Logic handles who can access) ---
app.post('/api/appointments', authMiddleware, roleMiddleware(['patient', 'staff']), appointmentController.createAppointment);
app.get('/api/appointments', authMiddleware, appointmentController.getAppointments);
app.get('/api/appointments/:id', authMiddleware, appointmentController.getAppointmentById);
app.patch('/api/appointments/:id', authMiddleware, roleMiddleware(['doctor', 'staff']), appointmentController.updateAppointment);
app.delete('/api/appointments/:id', authMiddleware, roleMiddleware(['admin']), appointmentController.deleteAppointment);

// --- Billing Routes ---
app.post('/api/billings', authMiddleware, roleMiddleware(['admin', 'staff']), billingController.createBilling);
app.get('/api/billings', authMiddleware, billingController.getBillings);
app.get('/api/billings/:id', authMiddleware, billingController.getBillingById);
app.patch('/api/billings/:id', authMiddleware, roleMiddleware(['admin', 'staff']), billingController.updateBilling);
app.delete('/api/billings/:id', authMiddleware, roleMiddleware(['admin']), billingController.deleteBilling);

// --- Report Routes ---
app.post('/api/reports', authMiddleware, roleMiddleware(['admin', 'doctor', 'staff']), upload.single('file'), reportController.uploadReport);
app.get('/api/reports', authMiddleware, reportController.getReports);
app.get('/api/reports/:id', authMiddleware, reportController.getReportById);
app.delete('/api/reports/:id', authMiddleware, roleMiddleware(['admin', 'staff']), reportController.deleteReport);

// Use the error handler as the last middleware
app.use(errorHandler);

// ======================= SERVER START =======================
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});