import validator from 'validator'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { uploadImage } from '../config/s3.js'
import razorpay from 'razorpay'
import {
  TABLES, newId, omit, putItem, getItem, queryByIndex, updateItem, reserveSlot, releaseSlot
} from '../config/dynamodb.js'
import { DEFAULT_USER_IMAGE } from '../config/defaults.js'

//API to register user
const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body
    if (!name || !email || !password) {
      return res.json({ success: false, message: 'Missing Details' })
    }
    if (!validator.isEmail(email)) {
      return res.json({ success: false, message: 'Enter a valid email' })
    }
    if (password.length < 8) {
      return res.json({ success: false, message: 'Enter a strong password' })
    }

    // DynamoDB has no unique rule, so check the email ourselves
    const existing = await queryByIndex(TABLES.users, 'email-index', 'email', email)
    if (existing.length) {
      return res.json({ success: false, message: 'User already exists' })
    }

    const salt = await bcrypt.genSalt(10)
    const hashedPassword = await bcrypt.hash(password, salt)

    const user = {
      _id: newId(),
      name,
      email,
      password: hashedPassword,
      image: DEFAULT_USER_IMAGE,
      address: { line1: '', line2: '' },
      gender: 'Not Selected',
      dob: 'Not Selected',
      phone: '00000000',
    }
    await putItem(TABLES.users, user)

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET)
    res.json({ success: true, token })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

//API for user login
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body
    const [user] = await queryByIndex(TABLES.users, 'email-index', 'email', email)
    if (!user) {
      return res.json({ success: false, message: 'User does not exist' })
    }
    const isMatch = await bcrypt.compare(password, user.password)
    if (isMatch) {
      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET)
      res.json({ success: true, token })
    } else {
      res.json({ success: false, message: 'Invalid Credentials' })
    }
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to get USER PROFILE data
const getProfile = async (req, res) => {
  try {
    const userId = req.user.id
    const user = await getItem(TABLES.users, userId)
    res.json({ success: true, userData: omit(user, 'password') })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

//API to update user profile
const updateProfile = async (req, res) => {
  try {
    const userId = req.user.id
    const { name, phone, address, dob, gender } = req.body
    const imageFile = req.file

    if (!name || !phone || !dob || !gender) {
      return res.json({ success: false, message: 'Data Missing' })
    }

    const fields = { name, phone, address: JSON.parse(address), dob, gender }

    if (imageFile) {
      fields.image = await uploadImage(imageFile, 'users')
    }

    await updateItem(TABLES.users, userId, fields)

    res.json({ success: true, message: 'Profile Updated' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// api to book appointment
const bookAppointment = async (req, res) => {
  try {
    const { docId, slotDate, slotTime } = req.body
    const userId = req.user.id

    const doctor = await getItem(TABLES.doctors, docId)
    if (!doctor || !doctor.available) {
      return res.json({ success: false, message: 'Doctor not available' })
    }

    const user = await getItem(TABLES.users, userId)
    if (!user) {
      return res.json({ success: false, message: 'User not found' })
    }

    // atomic slot booking: fails if someone else already took this slot
    const reserved = await reserveSlot(docId, slotDate, slotTime)
    if (!reserved) {
      return res.json({ success: false, message: 'Slot already booked' })
    }

    const filteredDoctor = omit(doctor, 'password', 'slots_booked')

    await putItem(TABLES.appointments, {
      _id: newId(),
      userId,
      userData: omit(user, 'password'),
      docId,
      docData: filteredDoctor,
      amount: doctor.fees,
      slotDate,
      slotTime,
      date: Date.now(),
      cancelled: false,
      payment: false,
      isCompleted: false,
    })

    res.json({ success: true, message: 'Appointment Booked' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// api to get user appointment for frontend (my-appointment page)
const listAppointment = async (req, res) => {
  try {
    const userId = req.user.id
    const appointments = (
      await queryByIndex(TABLES.appointments, 'userId-index', 'userId', userId)
    ).sort((a, b) => b.date - a.date)
    res.json({ success: true, appointments })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// api for cancel the appointment
const cancelAppointment = async (req, res) => {
  try {
    const userId = req.user.id
    const { appointmentId } = req.body

    const appointment = await getItem(TABLES.appointments, appointmentId)
    if (!appointment) return res.json({ success: false, message: 'Appointment not found' })
    if (appointment.userId !== userId)
      return res.json({ success: false, message: 'Unauthorized action' })

    await updateItem(TABLES.appointments, appointmentId, { cancelled: true })

    const { docId, slotDate, slotTime } = appointment
    await releaseSlot(docId, slotDate, slotTime)

    res.json({ success: true, message: 'Appointment Cancelled' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

const razorpayInstance = new razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
})

// api to make payment of appointment using razorpay
const paymentRazorpay = async (req, res) => {
  try {
    const { appointmentId } = req.body
    const appointmentData = await getItem(TABLES.appointments, appointmentId)

    if (!appointmentData || appointmentData.cancelled) {
      return res.json({ success: false, message: 'Appointment Cancelled or not found' })
    }

    const options = {
      amount: appointmentData.amount * 100,
      currency: process.env.CURRENCY,
      receipt: appointmentId,
    }

    const order = await razorpayInstance.orders.create(options)

    res.json({ success: true, order })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

//api to verify the payment of razorpay
const verifyRazorpay = async (req, res) => {
  try {
    const { razorpay_order_id } = req.body
    const orderInfo = await razorpayInstance.orders.fetch(razorpay_order_id)
    if (orderInfo.status === 'paid') {
      await updateItem(TABLES.appointments, orderInfo.receipt, { payment: true })
      res.json({ success: true, message: 'Payment Successful' })
    } else {
      res.json({ success: false, message: 'Payment failed' })
    }
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

export {
  registerUser, loginUser, getProfile, updateProfile, bookAppointment,
  listAppointment, cancelAppointment, paymentRazorpay, verifyRazorpay
}