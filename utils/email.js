const nodemailer = require('nodemailer');
const pug = require('pug');
const { htmlToText } = require('html-to-text');

module.exports = class Email {
  constructor(customer, url) {
    // console.log(url);
    this.to = customer.email;
    this.firstName = customer.firstName;
    this.url = url;
    this.from = `I Pro Mart <${process.env.EMAIL_FROM}>`;
  }

  newTransport() {
    if (process.env.NODE_ENV === 'production') {
      return nodemailer.createTransport({
        host: process.env.BREVO_HOST, // Brevo's SMTP server
        port: process.env.BREVO_PORT,
        secure: false, // true for 465, false for 587

        auth: {
          user: process.env.BREVO_LOGIN,
          pass: process.env.BREVO_SMTPKEY,
        },
      });
    }

    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: process.env.EMAIL_PORT,
      auth: {
        user: process.env.EMAIL_USERNAME,
        pass: process.env.EMAIL_PASSWORD,
      },
    });
  }

  async send(template, subject) {
    //idea: 1) Render HTML based on a pug template
    const html = pug.renderFile(`${__dirname}/../views/email/${template}.pug`, {
      firstName: this.firstName,
      url: this.url,
      subject,
    });
    //idea: 2) Define email options
    const mailOptions = {
      from: this.from,
      to: this.to,
      subject,
      html,
      text: htmlToText(html),
    };
    //idea: 3) Create a transport and send email
    await this.newTransport().sendMail(mailOptions);
  }

  async sendVerificationCode() {
    await this.send(
      'verifyEmail',
      `Your verification code (valid for only 10 minutes)`,
    );
  }

  async sendWelcome() {
    await this.send('welcome', 'Welcome to the I Pro Mart!');
  }

  async sendOrderStatus() {
    await this.send(
      'orderStatus',
      'Your Order Status Has Been Updated - I Pro Mart',
    );
  }

  async sendOrder() {
    await this.send(
      'order',
      'Your Order Has Been successfully Placed - I Pro Mart',
    );
  }

  async sendPasswordReset() {
    await this.send(
      'passwordReset',
      'Your password reset token (valid for only 10 minutes)',
    );
  }

  async sendRepairJob() {
    await this.send(
      'repairJobCreated',
      'Your Repair Job Has Been Created – IProMart',
    );
  }
};
