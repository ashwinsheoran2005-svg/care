import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const client = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: "ap-southeast-2" })
);

const SITE = "https://careconnect.site";
const about =
  "Dr. Davis has a strong commitment to delivering comprehensive medical care, focusing on preventive medicine, early diagnosis, and effective treatment strategies. Dr. Davis has a strong commitment to delivering comprehensive medical care, focusing on preventive medicine, early diagnosis, and effective treatment strategies.";

// [name, speciality, experience, fees, line1]
const rows = [
  ["Dr. Richard James", "General physician", "4 Years", 50, "17th Cross, Richmond"],
  ["Dr. Emily Larson", "Gynecologist", "3 Years", 60, "27th Cross, Richmond"],
  ["Dr. Sarah Patel", "Dermatologist", "1 Years", 30, "37th Cross, Richmond"],
  ["Dr. Christopher Lee", "Pediatricians", "2 Years", 40, "47th Cross, Richmond"],
  ["Dr. Jennifer Garcia", "Neurologist", "4 Years", 50, "57th Cross, Richmond"],
  ["Dr. Andrew Williams", "Neurologist", "4 Years", 50, "57th Cross, Richmond"],
  ["Dr. Christopher Davis", "General physician", "4 Years", 50, "17th Cross, Richmond"],
  ["Dr. Timothy White", "Gynecologist", "3 Years", 60, "27th Cross, Richmond"],
  ["Dr. Ava Mitchell", "Dermatologist", "1 Years", 30, "37th Cross, Richmond"],
  ["Dr. Jeffrey King", "Pediatricians", "2 Years", 40, "47th Cross, Richmond"],
  ["Dr. Zoe Kelly", "Neurologist", "4 Years", 50, "57th Cross, Richmond"],
  ["Dr. Patrick Harris", "Neurologist", "4 Years", 50, "57th Cross, Richmond"],
  ["Dr. Chloe Evans", "General physician", "4 Years", 50, "17th Cross, Richmond"],
  ["Dr. Ryan Martinez", "Gynecologist", "3 Years", 60, "27th Cross, Richmond"],
  ["Dr. Amelia Hill", "Dermatologist", "1 Years", 30, "37th Cross, Richmond"],
];

for (let i = 0; i < rows.length; i++) {
  const [name, speciality, experience, fees, line1] = rows[i];
  const n = i + 1;
  await client.send(
    new PutCommand({
      TableName: "careconnect-doctors",
      Item: {
        _id: `doc${n}`,
        name,
        email: `doc${n}@careconnect.com`,
        image: `${SITE}/doctors/doc${n}.png`,
        speciality,
        degree: "MBBS",
        experience,
        about,
        fees,
        available: true,
        slots_booked: {},
        address: { line1, line2: "Circle, Ring Road, London" },
        date: Date.now(),
      },
    })
  );
  console.log("Added", name);
}