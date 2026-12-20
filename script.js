/* =========================================================
   DDU Student Result Portal
   Frontend JavaScript
   ========================================================= */

/*
 * IMPORTANT:
 * Replace the placeholder below with your deployed Google
 * Apps Script Web App URL ending in /exec.
 */
const API_URL = "PASTE_YOUR_APPS_SCRIPT_WEB_APP_EXEC_URL_HERE";

let sessionToken = "";
let courseSheet = "";
let studentId = "";


/* =========================
   API COMMUNICATION
   ========================= */

async function api(action, data = {}) {
    const response = await fetch(API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
            action,
            ...data
        })
    });

    if (!response.ok) {
        throw new Error(`Server request failed (${response.status}).`);
    }

    return response.json();
}


/* =========================
   USER MESSAGES
   ========================= */

function alertBox(elementId, message, type = "danger") {
    const container = document.getElementById(elementId);
    const alert = document.createElement("div");

    alert.className = `alert alert-${type} py-2`;
    alert.textContent = String(message);

    container.replaceChildren(alert);
}

function clearAlert(elementId) {
    document.getElementById(elementId).replaceChildren();
}


/* =========================
   LOAD COURSE / SECTION LIST
   ========================= */

async function loadCourses() {
    const courseSelect = document.getElementById("course");

    try {
        const data = await api("getCourses");

        courseSelect.replaceChildren();

        const defaultOption = document.createElement("option");
        defaultOption.value = "";
        defaultOption.textContent = "Select course / section";
        courseSelect.appendChild(defaultOption);

        (data.courses || []).forEach(course => {
            const option = document.createElement("option");

            option.value = course.sheet;
            option.textContent = course.name;

            courseSelect.appendChild(option);
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
        }
    } catch (error) {
        courseSelect.replaceChildren();

        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Could not load courses";

        courseSelect.appendChild(option);
        alertBox("loginAlert", error.message || "Could not load courses.");
    }
}


/* =========================
   OPEN STUDENT PORTAL
   ========================= */

function enterPortal(data) {
    sessionToken = data.sessionToken;

    document.getElementById("loginPanel").classList.add("d-none");
    document.getElementById("resultPanel").classList.remove("d-none");

    renderStudent(data.student);

    if (data.firstLogin) {
        alertBox(
            "pwAlert",
            "First login: set a new password before signing out.",
            "warning"
        );
    }
}


/* =========================
   PASSWORD LOGIN
   ========================= */

async function handlePasswordLogin() {
    courseSheet = document.getElementById("course").value;
    studentId = document.getElementById("studentId").value.trim();

    const password = document.getElementById("password").value;

    if (!courseSheet || !studentId || !password) {
        alertBox(
            "loginAlert",
            "Select course and enter Student ID and password."
        );
        return;
    }

    const button = document.getElementById("passwordLogin");
    button.disabled = true;

    try {
        clearAlert("loginAlert");

        const data = await api("passwordLogin", {
            courseSheet,
            studentId,
            password
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
            return;
        }

        enterPortal(data);
    } catch (error) {
        alertBox("loginAlert", error.message || "Unable to sign in. Try again.");
    } finally {
        button.disabled = false;
    }
}


/* =========================
   REQUEST TELEGRAM OTP
   ========================= */

async function handleSendOtp() {
    courseSheet = document.getElementById("course").value;
    studentId = document.getElementById("studentId").value.trim();

    if (!courseSheet || !studentId) {
        alertBox(
            "loginAlert",
            "Select your course and enter Student ID."
        );
        return;
    }

    const button = document.getElementById("sendOtp");

    button.disabled = true;
    button.textContent = "Sending...";

    try {
        clearAlert("loginAlert");

        const data = await api("requestOtp", {
            courseSheet,
            studentId
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
            return;
        }

        alertBox(
            "loginAlert",
            data.message || "OTP sent to your registered Telegram account.",
            "success"
        );

        document.getElementById("otpArea").classList.remove("d-none");
    } catch (error) {
        alertBox("loginAlert", error.message || "Network error. Try again.");
    } finally {
        button.disabled = false;
        button.textContent = "Send OTP to Telegram";
    }
}


/* =========================
   VERIFY TELEGRAM OTP
   ========================= */

async function handleVerifyOtp() {
    const otp = document.getElementById("otp").value.trim();

    if (!/^\d{6}$/.test(otp)) {
        alertBox("loginAlert", "Enter a valid 6-digit OTP.");
        return;
    }

    const button = document.getElementById("verifyOtp");
    button.disabled = true;

    try {
        const data = await api("verifyOtp", {
            courseSheet,
            studentId,
            otp
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
            return;
        }

        enterPortal(data);
    } catch (error) {
        alertBox("loginAlert", error.message || "OTP verification failed.");
    } finally {
        button.disabled = false;
    }
}


/* =========================
   DISPLAY STUDENT PROFILE
   ========================= */

function renderStudent(student) {
    const profileData = student.profile || {};

    // Display the student's full name.
    const fullName = [
        profileData["First Name"],
        profileData["Father Name"],
        profileData["GFather Name"]
    ].filter(Boolean).join(" ");

    document.getElementById("studentName").textContent = fullName;

    // Display profile information.
    const profile = document.getElementById("profile");
    profile.replaceChildren();

    Object.entries(profileData).forEach(([key, value]) => {
        const column = document.createElement("div");
        column.className = "col-sm-6 col-md-4";

        const label = document.createElement("div");
        label.className = "small muted";
        label.textContent = key;

        const fieldValue = document.createElement("div");
        fieldValue.className = "fw-semibold";
        fieldValue.textContent = value ?? "";

        column.append(label, fieldValue);
        profile.appendChild(column);
    });

    // Display assessment results.
    const assessmentBody = document.getElementById("assessmentRows");
    assessmentBody.replaceChildren();

    const assessments = student.assessments || [];

    assessments.forEach(assessment => {
        const row = document.createElement("tr");

        const labelCell = document.createElement("td");
        labelCell.textContent = assessment.label ?? "";

        const valueCell = document.createElement("td");
        valueCell.className = "score";
        valueCell.textContent = assessment.value ?? "";

        row.append(labelCell, valueCell);
        assessmentBody.appendChild(row);
    });

    // Display a message when no assessment records exist.
    if (assessments.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 2;
        cell.className = "text-center muted";
        cell.textContent = "No assessment records found.";

        row.appendChild(cell);
        assessmentBody.appendChild(row);
    }
}


/* =========================
   CHANGE PASSWORD
   ========================= */

async function handleChangePassword() {
    const newPassword = document.getElementById("newPassword").value;

    if (newPassword.length < 8) {
        alertBox(
            "pwAlert",
            "Password must contain at least 8 characters."
        );
        return;
    }

    const button = document.getElementById("changePassword");
    button.disabled = true;

    try {
        const data = await api("changePassword", {
            sessionToken,
            newPassword
        });

        if (data.error) {
            alertBox("pwAlert", data.error);
            return;
        }

        document.getElementById("newPassword").value = "";

        alertBox(
            "pwAlert",
            data.message || "Password updated successfully.",
            "success"
        );
    } catch (error) {
        alertBox("pwAlert", error.message || "Could not update password.");
    } finally {
        button.disabled = false;
    }
}


/* =========================
   LOGOUT
   ========================= */

async function handleLogout() {
    const button = document.getElementById("logout");
    button.disabled = true;

    try {
        await api("logout", {
            sessionToken
        });

        sessionToken = "";
        window.location.reload();
    } catch (error) {
        alertBox("pwAlert", error.message || "Logout failed. Try again.");
        button.disabled = false;
    }
}


/* =========================
   EVENT LISTENERS
   ========================= */

document
    .getElementById("passwordLogin")
    .addEventListener("click", handlePasswordLogin);

document
    .getElementById("sendOtp")
    .addEventListener("click", handleSendOtp);

document
    .getElementById("verifyOtp")
    .addEventListener("click", handleVerifyOtp);

document
    .getElementById("changePassword")
    .addEventListener("click", handleChangePassword);

document
    .getElementById("logout")
    .addEventListener("click", handleLogout);


/* =========================
   APPLICATION INITIALIZATION
   ========================= */

loadCourses();
