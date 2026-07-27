import nodemailer from "nodemailer";
import { configDotenv } from "dotenv";
import OTPModel from "../models/otp.js";
import { SignupEmailTemplate, PasswordResetEmailTemplate } from "../templates/emailTemplate.js";

configDotenv();

const createTransporter = () => {
  const email = process.env.EMAIL?.trim();
  const appPassword = process.env.APP_PASSWORD?.replace(/\s+/g, "").trim();

  if (!email || !appPassword) {
    throw new Error("Email credentials are not configured. Set EMAIL and APP_PASSWORD in your environment.");
  }

  return nodemailer.createTransport({
    service: "gmail",
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: email,
      pass: appPassword,
    },
  });
};

const sendOtpEmail = async (user, subject, templateBuilder) => {
  const otp = Math.floor(100000 + Math.random() * 900000);
  const transporter = createTransporter();

  const mailOptions = {
    from: process.env.EMAIL?.trim(),
    to: user,
    subject,
    html: templateBuilder(user, otp),
  };

  await transporter.sendMail(mailOptions);

  await OTPModel.updateMany({ email: user, isUsed: false }, { $set: { isUsed: true } });

  await OTPModel.create({
    otp,
    email: user,
  });
};

export const sendMail = async (user) => {
  await sendOtpEmail(user, "User Signup", SignupEmailTemplate);
};

export const sendPasswordResetMail = async (user) => {
  await sendOtpEmail(user, "Password Reset Request", PasswordResetEmailTemplate);
};
