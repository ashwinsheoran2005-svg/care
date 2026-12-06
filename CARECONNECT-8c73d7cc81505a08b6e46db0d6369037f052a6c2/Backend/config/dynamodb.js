import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient, PutCommand, GetCommand,
  QueryCommand, ScanCommand, UpdateCommand, DeleteCommand
} from '@aws-sdk/lib-dynamodb'
import { randomUUID } from 'crypto'

const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'ap-southeast-2' })
const ddb = DynamoDBDocumentClient.from(client, { removeUndefinedValues: true })

export const TABLES = {
  users: 'careconnect-users',
  doctors: 'careconnect-doctors',
  appointments: 'careconnect-appointments',
}

export const newId = () => randomUUID()

// copy of an object without the given keys (e.g. omit(user, 'password'))
export const omit = (obj, ...keys) => {
  const copy = { ...obj }
  keys.forEach((k) => delete copy[k])
  return copy
}

export const putItem = (table, item) =>
  ddb.send(new PutCommand({ TableName: table, Item: item }))

export const getItem = async (table, id) =>
  (await ddb.send(new GetCommand({ TableName: table, Key: { _id: id } }))).Item

export const deleteItem = (table, id) =>
  ddb.send(new DeleteCommand({ TableName: table, Key: { _id: id } }))

export const queryByIndex = async (table, index, key, value) =>
  (await ddb.send(new QueryCommand({
    TableName: table,
    IndexName: index,
    KeyConditionExpression: '#k = :v',
    ExpressionAttributeNames: { '#k': key },
    ExpressionAttributeValues: { ':v': value },
  }))).Items || []

export const scanAll = async (table) => {
  let items = [], key
  do {
    const r = await ddb.send(new ScanCommand({ TableName: table, ExclusiveStartKey: key }))
    items = items.concat(r.Items || [])
    key = r.LastEvaluatedKey
  } while (key)
  return items
}

export const updateItem = async (table, id, fields) => {
  const names = {}, values = {}, sets = []
  Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .forEach(([k, v], i) => {
      names[`#f${i}`] = k
      values[`:v${i}`] = v
      sets.push(`#f${i} = :v${i}`)
    })
  if (!sets.length) return
  return ddb.send(new UpdateCommand({
    TableName: table,
    Key: { _id: id },
    UpdateExpression: 'SET ' + sets.join(', '),
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  }))
}

// Atomically books a slot on the doctor item.
// Returns true if booked, false if the slot was already taken.
// This replaces the unique index you had in MongoDB.
export const reserveSlot = async (docId, slotDate, slotTime) => {
  const doctor = await getItem(TABLES.doctors, docId)
  const exists = !!doctor?.slots_booked?.[slotDate]
  try {
    await ddb.send(new UpdateCommand({
      TableName: TABLES.doctors,
      Key: { _id: docId },
      UpdateExpression: exists
        ? 'SET slots_booked.#d = list_append(slots_booked.#d, :t)'
        : 'SET slots_booked.#d = :t',
      ConditionExpression: exists
        ? 'NOT contains(slots_booked.#d, :s)'
        : 'attribute_not_exists(slots_booked.#d)',
      ExpressionAttributeNames: { '#d': slotDate },
      ExpressionAttributeValues: exists
        ? { ':t': [slotTime], ':s': slotTime }
        : { ':t': [slotTime] },
    }))
    return true
  } catch (e) {
    if (e.name === 'ConditionalCheckFailedException') return false
    throw e
  }
}

// normalise "10:00 AM" / "10:00" so both formats compare equal
const canon = (s) => {
  s = s.trim().toUpperCase().replace(/\s+/g, '')
  if (s.includes('AM') || s.includes('PM')) {
    const [, hRaw, m] = s.match(/(\d{1,2}):(\d{2})/)
    let h = +hRaw
    if (s.endsWith('PM') && h !== 12) h += 12
    if (s.endsWith('AM') && h === 12) h = 0
    return `${String(h).padStart(2, '0')}:${m}`
  }
  return s
}

// frees a slot again when an appointment is cancelled
export const releaseSlot = async (docId, slotDate, slotTime) => {
  const doctor = await getItem(TABLES.doctors, docId)
  if (!doctor?.slots_booked?.[slotDate]) return
  const slots_booked = { ...doctor.slots_booked }
  slots_booked[slotDate] = slots_booked[slotDate].filter((t) => canon(t) !== canon(slotTime))
  if (slots_booked[slotDate].length === 0) delete slots_booked[slotDate]
  await updateItem(TABLES.doctors, docId, { slots_booked })
}