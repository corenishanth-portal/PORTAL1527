# ClassHub User Guide (Special Classes & Tours/Events)

## 1. For Admins (Main Role)
1. **Configure School Timing (IST):**
   - Go to **Admin Settings → School Timing** (`/dashboard/admin/settings?tab=timing`).
   - Set **School Start Time** (e.g. `09:00`), **School End Time** (e.g. `15:30`), regular **School Days**, and any additional **Holiday Dates** (automatically merged with School Calendar holidays).
2. **Create a Special Class or Tour/Event:**
   - Open **ClassHub → Special Classes** (`/dashboard/admin/classhub/special-classes`) or **Tours & Events** (`/dashboard/admin/classhub/tours-events`).
   - Click **+ New Special Class / New Tour / Event** to launch the 5-step wizard:
     1. **Details:** Name/Title, Type (`TOUR` / `EVENT`), Location, Description.
     2. **Schedule:** Start Date, Start Time, End Date, End Time in **Asia/Kolkata (IST)**. The live preview shows *"Counts X school hours over Y school days"*.
     3. **Staff:** Search and select one or more teachers/school staff.
     4. **Students:** Pick a class and add the whole class or select individual students.
     5. **Review:** Confirm and create.
3. **Manage Sessions, Attendance & Reports:**
   - Click **Open Session** to view the tabbed detail page (**Overview**, **Participants**, **Attendance**, **Messages**, **Settings**).
   - Export per-student school-hour attendance percentages as CSV from the **Attendance** tab.
   - Admins can correct any school day's attendance at any time (recorded in `SessionAttendanceAudit`).

## 2. For Assigned Teachers & Staff
1. Open **ClassHub** (`/dashboard/teacher/classhub`) from the sidebar to see **My Sessions** grouped into **Today / Ongoing**, **Upcoming**, and **Completed**.
2. **Mark Attendance:**
   - Only valid school days of the session are selectable.
   - Attendance can be marked only while the school-hours window is open (from window start until 60 minutes after window end). Outside this window, the UI displays a lock banner.
   - Tap **Present / Absent / Late / Excused** per student (auto-saves per tap with offline retry) or use **Mark All Present**.
   - Click **Submit & Notify Absent** to send idempotent FCM push alerts to parents of absent students.
3. **Send Messages:**
   - Switch to the **Messages** tab to send announcements (with optional image attachment) to Parents, Teachers, or Both.

## 3. For Parents
1. Open **ClassHub** (`/dashboard/parent/classhub`) from the sidebar or bottom navigation.
2. View your child's enrolled **Special Classes** (including assigned grades & remarks) and **Tours & Events** (including confirmation status & notes).
3. Click **Messages** on any session card (or tap a push notification) to view announcements and attached images inside the screenshot-protected Parent Portal.
