import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import fs from 'fs/promises'
import path from 'path'
import { randomUUID } from 'crypto'

const region = process.env.AWS_REGION || 'ap-southeast-2'
const s3 = new S3Client({ region })

// Uploads a multer file to S3 and returns its public URL.
// folder: 'doctors' or 'users'
export const uploadImage = async (file, folder) => {
  const ext = path.extname(file.originalname || file.path) || '.jpg'
  const key = `${folder}/${randomUUID()}${ext}`

  await s3.send(new PutObjectCommand({
    Bucket: process.env.S3_BUCKET,
    Key: key,
    Body: await fs.readFile(file.path),
    ContentType: file.mimetype,
  }))

  // remove the temporary file multer saved on the server
  await fs.unlink(file.path).catch(() => {})

  return `https://${process.env.S3_BUCKET}.s3.${region}.amazonaws.com/${key}`
}
