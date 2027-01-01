# KBP Maharashtra Online Exam

The online version of the KBP (कोण बनणार पोलीस) Sunday exam for Maharashtra Police Bharti students. The site text is in Marathi and designed for phones first (Android and iPhone).

**Students**
- Register and log in with their **email ID**. They also give a mobile number for WhatsApp.
- Pay the monthly fee (₹200) by **scanning the UPI QR code**. The QR has the amount filled in; on a phone they can tap the pay button instead. Then they enter the UTR number and upload a screenshot of the payment.
- Write 4 Sunday papers, at the same time as the offline exam. The timer runs on the server and answers save automatically.
- After each paper closes, they see their marks, the answer key and their rank. The monthly leaderboard adds up all 4 papers (e.g. 88+85+90+83 = 346). There is one online topper per month.
- See alerts (payment, paper reminder, result) and messages from KBP in their inbox (संदेश).

**Admin** (Admin → tabs at the top)
- **Batches**: choose the month to create its batch with one paper for each Sunday (up to 4), edit or delete papers, and add the questions (Marathi or English) by uploading a Word file (.docx) or pasting them. After a Word upload you check and edit every question before it is saved. Saved questions can be edited too.
- **Payments**: check each UTR and screenshot, then Approve or Reject. Screenshots are private: only admins can open them.
- **Students**: search students and reset a password.
- **Messages**: send a message to all students, one batch or one student. It appears in their inbox on the website.
- **Winners**: add winner photos, names, scores and prizes. They appear in "आमचे विजेते" on the home page.
- **Site content**: edit the home page text, the prize, the announcement banner, the contact links (Instagram / WhatsApp / email), the UPI ID, an optional QR image, the FAQ, and the Terms / Refund / Privacy pages.

## Run it on your computer

You need Node.js 22.13 or newer.

```powershell
cd app
npm install
npm run create-admin -- you@example.com "a-strong-password" "Your Name"
npm start
```

Open http://localhost:3000 and log in with that email and password. Run `create-admin` once for each admin. If you run it for an email that is already registered, that account becomes an admin.

**Demo data:** start with no `data/` folder, then run `npm run seed-demo`. It creates fake students (`@example.com`), a batch with a live paper, and a demo UPI ID. Run `npm run remove-demo` before going live: it deletes only the demo records, after asking you, and keeps everything real.

## Before going live

1. Create the real admin accounts with `create-admin`.
2. In **Site content**, set the real **UPI ID** and payee name. Check the QR code by scanning it with a real UPI app and paying ₹1 to yourself.
3. Set the prize text, the WhatsApp number and the contact email.
4. **Have a lawyer or accountant review the Terms, Refund and Privacy text.** The built-in text is only a draft. Also check GST and receipt rules for the fee, and the rules for prizes.
5. Get each winner's permission before you publish their photo.

## Putting it online

The data lives in the `data/` folder:
- `kbp.db`: the database
- `uploads/`: winner photos
- `private/`: payment screenshots

So the site needs a host with a **persistent disk**, for example Railway, Render (with a disk), Fly.io, or a small VPS (~₹400–600/month). Set these environment variables:
- `DATA_DIR`: the path of the disk
- `NODE_ENV=production`

The start command is `npm start`. Always serve the site over **HTTPS**. Back up the whole `data/` folder after every Sunday paper.

## Emails

**What the site sends automatically:**
- Welcome email when a student registers.
- "Payment received" to the student, and a "new payment" alert to every admin.
- Admission confirmed (with the paper schedule), or payment rejected (with the reason).
- A reminder a few hours before each paper.
- The result after each paper closes: marks, rank and monthly total.
- A password-reset link from "पासवर्ड विसरलात?" on the login page. The link is valid for 1 hour and works only once.

**Admin → Emails** shows each email's status (sent, waiting or failed), a View button for each email, a Retry button for failed ones, and a "Send test email" button.

**Turning it on:** until SMTP is set up, the site runs in **preview mode**. Nothing is sent; each email is saved as a file in `data/mail-preview/`. To send for real:
1. Create an account with an email service and verify the sender address or domain you will send from. Examples are Brevo, Amazon SES, Resend and Zoho. Gmail works only for small numbers, about 500 emails a day.
2. On a host that blocks email ports (such as Render's free plan), set `BREVO_API_KEY` and `MAIL_FROM` instead of the SMTP settings. Otherwise, copy `.env.example` to `.env` and fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `SITE_URL`.
3. Restart the server. On Admin → Emails, click **Check connection**, then **Send test email**.

Plan for volume. Every Sunday each student gets a reminder and a result, so 500 students means about 1,000 emails that day. Free plans often have a daily limit. To keep emails out of spam, send from your own domain and set up its SPF/DKIM records as the email service explains.

## Not built yet

- **Automatic payment confirmation** (Razorpay / Cashfree): this needs a merchant account in KBP's name. For now the admin approves each UTR by hand.
- **Anti-cheating:** the site only counts app and tab switches. It cannot stop a student using a second phone.
