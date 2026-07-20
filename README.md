\# ClassTracker — Student Analytics Hub



A full-stack classroom management web app for tracking student attendance, performance, and exam records with visual analytics.



\*\*Live demo:\*\* https://student-analytical-hub.onrender.com

\*(free hosting — first load may take \~30-50 seconds if the app has been idle)\*



\## Features



\- Student management (add, organize, search students)

\- Attendance tracking

\- Exam/performance tracking

\- Visual analytics dashboard

\- Secure authentication (register/login)



\## Tech Stack



\- \*\*Frontend:\*\* React, Vite, Tailwind CSS

\- \*\*Backend:\*\* Express.js, TypeScript

\- \*\*Database:\*\* PostgreSQL with Drizzle ORM

\- \*\*Auth:\*\* Passport.js with session-based login



\## Running Locally



\### Prerequisites

\- \[Node.js](https://nodejs.org/) (v20 or higher)

\- A PostgreSQL database — free options: \[Neon](https://neon.tech) or local Postgres install



\### Setup



1\. Clone the repo

```bash

&#x20;  git clone https://github.com/SaadShaikh14/student-analytical-hub.git

&#x20;  cd student-analytical-hub

```



2\. Install dependencies

```bash

&#x20;  npm install

```



3\. Create a `.env` file in the root folder (copy from `.env.example`) and fill in your own values:

```bash

&#x20;  cp .env.example .env

```

&#x20;  Then edit `.env` with your database connection string and a random session secret.



4\. Push the database schema

```bash

&#x20;  npm run db:push

```



5\. Start the dev server

```bash

&#x20;  npm run dev

```



6\. Open `http://localhost:5001` in your browser



\## Author



\*\*Saad Shaikh\*\*

\[GitHub](https://github.com/SaadShaikh14) · \[LinkedIn](https://linkedin.com/in/saad-shaikh14)

