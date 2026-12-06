import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import {
  TABLES, omit, getItem, queryByIndex, scanAll, updateItem
} from '../config/dynamodb.js'

// all appointments of one doctor (small data, so a filtered scan is fine)
const getDoctorAppointments = async (docId) =>
  (await scanAll(TABLES.appointments)).filter((a) => a.docId === docId)

const changeAvailability = async (req, res) => {
  try {
    const { docId } = req.body

    const docData = await getItem(TABLES.doctors, docId)
    if (!docData) return res.json({ success: false, message: 'Doctor not found' })

    await updateItem(TABLES.doctors, docId, { available: !docData.available })

    res.json({ success: true, message: 'Availability Changed' })
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

const doctorList = async (req, res) => {
  try {
    const items = await scanAll(TABLES.doctors)
    const doctors = items.map((d) => omit(d, 'password', 'email'))
    res.json({ success: true, doctors })
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

const getDoctorById = async (req, res) => {
  try {
    const { id } = req.params
    const found = await getItem(TABLES.doctors, id)
    if (!found) {
      return res.status(404).json({ success: false, message: 'Doctor not found' })
    }
    res.json({ success: true, doctor: omit(found, 'password', 'email') })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API for doctor login
const loginDoctor = async (req, res) => {
  try {
    const { email, password } = req.body
    const [doctor] = await queryByIndex(TABLES.doctors, 'email-index', 'email', email)
    if (!doctor) {
      return res.json({ success: false, message: 'Invalid Credentials' })
    }
    const isMatch = await bcrypt.compare(password, doctor.password)
    if (isMatch) {
      const token = jwt.sign({ id: doctor._id }, process.env.JWT_SECRET)
      res.json({ success: true, token })
    } else {
      res.json({ success: false, message: 'Invalid Credentials' })
    }
  } catch (error) {
    console.log(error)
    res.json({ success: false, message: error.message })
  }
}

// API to get doctors appointment for doctor panel
const appointmentsDoctor = async (req, res) => {
  try {
    const docId = req.doctor.id
    const appointments = (await getDoctorAppointments(docId)).sort((a, b) => b.date - a.date)
    res.json({ success: true, appointments })
  } catch (error) {
    console.log('Doctor Appointments Error:', error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to mark appointment complete for doctor panel
const appointmentComplete = async (req, res) => {
  try {
    const doctorId = req.doctor.id
    const { appointmentId } = req.body

    const appt = await getItem(TABLES.appointments, appointmentId)
    if (appt && appt.docId === doctorId) {
      await updateItem(TABLES.appointments, appointmentId, { isCompleted: true })
      return res.json({ success: true, message: 'Appointment Complete' })
    }
    res.json({ success: false, message: 'Mark Failed' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to cancel appointment for doctor panel
const appointmentCancel = async (req, res) => {
  try {
    const doctorId = req.doctor.id
    const { appointmentId } = req.body

    const appt = await getItem(TABLES.appointments, appointmentId)
    if (appt && appt.docId === doctorId) {
      await updateItem(TABLES.appointments, appointmentId, { cancelled: true })
      return res.json({ success: true, message: 'Appointment Cancelled' })
    }
    res.json({ success: false, message: 'Cancellation Failed' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to get dashboard data for dashboard panel
const doctorDashboard = async (req, res) => {
  try {
    const docId = req.doctor.id
    const appointments = (await getDoctorAppointments(docId)).sort((a, b) => b.date - a.date)

    let earnings = 0
    appointments.forEach((item) => {
      if (item.isCompleted || item.payment) {
        earnings += item.amount
      }
    })

    const patients = []
    appointments.forEach((item) => {
      if (!patients.includes(item.userId)) {
        patients.push(item.userId)
      }
    })

    const dashData = {
      earnings,
      appointments: appointments.length,
      patients: patients.length,
      latestAppointments: appointments.slice(0, 5),
    }
    res.json({ success: true, dashData })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to get doctor profile for doctor panel
const doctorProfile = async (req, res) => {
  try {
    const docId = req.doctor.id
    const doctor = await getItem(TABLES.doctors, docId)
    res.json({ success: true, profileData: omit(doctor, 'password') })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

// API to update the doctor profile
const updateDoctorProfile = async (req, res) => {
  try {
    const docId = req.doctor.id
    const { fees, address, available } = req.body

    await updateItem(TABLES.doctors, docId, {
      fees: fees !== undefined ? Number(fees) : undefined,
      address,
      available,
    })

    res.json({ success: true, message: 'Profile Updated' })
  } catch (error) {
    console.log(error)
    res.status(500).json({ success: false, message: error.message })
  }
}

export {
  changeAvailability, doctorList, getDoctorById, loginDoctor, appointmentsDoctor,
  appointmentCancel, appointmentComplete, doctorDashboard, doctorProfile, updateDoctorProfile
}