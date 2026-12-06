import validator from 'validator'
import bcrypt from 'bcrypt'
import { uploadImage } from '../config/s3.js'
import jwt from 'jsonwebtoken'
import {
  TABLES, newId, omit, putItem, getItem, queryByIndex, scanAll, updateItem, releaseSlot
} from '../config/dynamodb.js'

// API FOR ADDING THE DOCTORS
const addDoctor = async (req, res) => {
  try {
    const { name, email, password, speciality, degree, experience, about, fees, address } = req.body
    const imageFile = req.file

    if (!name || !email || !password || !speciality || !degree || !experience || !about || !fees || !address) {
      return res.json({ success: false, message: 'Missing Details' })
    }

    if (!validator.isEmail(email)) {
      return res.json({ success: false, message: 'Please Enter a Valid Email' })
    }

    if (password.length < 6) {
      return res.json({ success: false, message: 'Please Enter a Strong Password' })
    }

    // DynamoDB has no unique rule, so check the email ourselves
    const existing = await queryByIndex(TABLES.doctors, 'email-index', 'email', email)
    if (existing.length) {
      return res.json({ success: false, message: 'Doctor already exists' })
    }

    const salt = await bcrypt.genSalt(10)
    const hashedPassword = await bcrypt.hash(password, salt)

    const imageUrl = await uploadImage(imageFile, 'doctors')

    const doctorData = {
      _id: newId(),
      name,
      email,
      image: imageUrl,
      password: hashedPassword,
      speciality,
      degree,
      experience,
      about,
      available: true,
      fees: Number(fees),
      address: JSON.parse(address),
      date: Date.now(),
      slots_booked: {},
    }
    await putItem(TABLES.doctors, doctorData)

    res.json({ success: true, message: 'Doctor added' })
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

// API for admin login
const loginAdmin = async (req, res) => {
  try {
    const { email, password } = req.body
    if (email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
      const token = jwt.sign(email + password, process.env.JWT_SECRET)
      res.json({ success: true, token })
    } else {
      res.json({ success: false, message: 'Invalid Credentials' })
    }
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

// API to get all doctors list for admin panel
const allDoctors = async (req, res) => {
  try {
    const items = await scanAll(TABLES.doctors)
    const doctors = items.map((d) => omit(d, 'password'))
    res.json({ success: true, doctors })
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

// API to get all appointments list
const appointmentsAdmin = async (req, res) => {
  try {
    const appointments = (await scanAll(TABLES.appointments)).sort((a, b) => a.date - b.date)
    res.json({ success: true, appointments })
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

// api to cancel the appointments from admin side
const appointmentCancel = async (req, res) => {
  try {
    const { appointmentId } = req.body

    const appointment = await getItem(TABLES.appointments, appointmentId)
    if (!appointment) return res.json({ success: false, message: 'Appointment not found' })

    await updateItem(TABLES.appointments, appointmentId, { cancelled: true })

    const { docId, slotDate, slotTime } = appointment
    await releaseSlot(docId, slotDate, slotTime)

    res.json({ success: true, message: 'Appointment Cancelled' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to get dashboard data for admin panel
const adminDashboard = async (req, res) => {
  try {
    const doctors = await scanAll(TABLES.doctors)
    const users = await scanAll(TABLES.users)
    const appointments = (await scanAll(TABLES.appointments)).sort((a, b) => b.date - a.date)

    const dashData = {
      doctors: doctors.length,
      appointments: appointments.length,
      patients: users.length,
      latestAppointments: appointments.slice(0, 5),
    }
    res.json({ success: true, dashData })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

export { addDoctor, loginAdmin, allDoctors, appointmentsAdmin, appointmentCancel, adminDashboard }