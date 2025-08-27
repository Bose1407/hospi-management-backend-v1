Hospital Management APIREADME.mdThis is a comprehensive backend API for a hospital management system. It's built with Node.js and Express.js, using MongoDB for the database. The API provides robust features for user authentication, role-based access control, and managing various hospital-related data.Key FeaturesSecure Authentication: User registration, login, and token refresh using JWTs and refresh tokens stored in cookies.Role-Based Access Control (RBAC): Four distinct user roles (admin, doctor, patient, staff) with specific permissions for each endpoint.CRUD Operations: Full functionality to manage users, patients, doctors, appointments, billing records, and medical reports.File Uploads: Integration with Cloudinary for secure storage of medical reports (e.g., PDF, images).Password Management: Features for forgotten passwords with secure reset tokens sent via email.Technologies UsedBackend: Node.js, Express.jsDatabase: MongoDB with Mongoose ODMAuthentication: JWT (JSON Web Tokens), bcrypt for password hashingFile Storage: CloudinaryEmailing: NodemailerOther: cors, cookie-parser, multer, PDFKit, cryptoInstallation & SetupClone the repository:git clone <repository-url>
cd <project-directory>
Install dependencies:npm install
Create a .env file in the root directory and add the following environment variables. Replace the placeholder values with your actual credentials.PORT=3000
FRONTEND_URL=http://localhost:3000
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=a_strong_random_string_for_jwt
REFRESH_SECRET=another_strong_random_string
CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret
EMAIL_HOST=your_smtp_host
EMAIL_PORT=587 # or 465 for secure
EMAIL_USER=your_email_address
EMAIL_PASS=your_email_password
Run the server:node index.js
The server will start at http://localhost:3000 (or your specified port).API GuideAll endpoints are prefixed with /api. The base URL is http://localhost:3000/api. All API responses will follow a consistent JSON format:Success:{
  "success": true,
  "data": {
    "resourceName": {}
  }
}
Error:{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "A descriptive error message."
  }
}
1. Authentication & AuthorizationAuthentication is handled via a JWT in the Authorization: Bearer <token> header. A refresh token is also used to get new access tokens when the old one expires.MethodEndpointDescriptionAccessPOST/auth/registerRegisters a new user. Default role is patient.publicPOST/auth/loginLogs in a user and returns an access token.publicPOST/auth/refreshIssues a new access token using a refresh token.publicPOST/auth/logoutLogs out the current user by deleting the token.authenticatedGET/auth/meGets the current authenticated user's profile.authenticatedPOST/auth/forgot-passwordSends a password reset email.publicPOST/auth/reset-passwordResets the user's password using a token.public2. User EndpointsMethodEndpointDescriptionAccessGET/usersRetrieves a paginated list of all users.admin, staffGET/users/:idGets a single user by ID.admin, staffPOST/usersCreates a new user (admin can create any role).adminPATCH/users/:idUpdates a user's information.admin, selfDELETE/users/:idDeletes a user and their related data.admin3. Patient EndpointsMethodEndpointDescriptionAccessGET/patientsRetrieves a list of all patients with optional search.admin, doctor, staffGET/patients/:idGets a single patient by ID.admin, doctor, staffPATCH/patients/:idUpdates a patient record.admin, staffDELETE/patients/:idDeletes a patient record.admin4. Doctor EndpointsMethodEndpointDescriptionAccessGET/doctorsRetrieves a list of all doctors.admin, patient, staffGET/doctors/:idGets a single doctor by ID.admin, patient, staffPATCH/doctors/:idUpdates a doctor's information.admin, staffDELETE/doctors/:idDeletes a doctor record.admin5. Appointment EndpointsMethodEndpointDescriptionAccessPOST/appointmentsCreates a new appointment.patient, staffGET/appointmentsGets all appointments (filtered by user's role).authenticated (any role)GET/appointments/:idGets a specific appointment.authenticated (patient/doctor own)PATCH/appointments/:idUpdates an appointment's status or notes.doctor, staffDELETE/appointments/:idDeletes an appointment.admin6. Billing EndpointsMethodEndpointDescriptionAccessPOST/billingsCreates a new billing record.admin, staffGET/billingsGets all billing records (filtered by user's role).authenticated (any role)GET/billings/:idGets a specific billing record.authenticated (patient own)PATCH/billings/:idUpdates a billing record.admin, staffDELETE/billings/:idDeletes a billing record.admin7. Report EndpointsMethodEndpointDescriptionAccessPOST/reportsUploads a medical report file to a patient.admin, doctor, staffGET/reportsGets all reports for a specific patient.authenticated (patient own)GET/reports/:idGets a single report by ID.authenticated (patient own)DELETE/reports/:idDeletes a medical report.admin, staff