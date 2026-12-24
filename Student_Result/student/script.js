
/* =========================================================
   DDU STUDENT RESULT PORTAL
   Frontend JavaScript
   ========================================================= */

/*
 * IMPORTANT:
 * Replace this placeholder with your deployed Google Apps
 * Script Web App URL ending in /exec.
 */
const API_URL = "https://script.google.com/macros/s/AKfycbyiR2kn71wLotFgOoSmw0NH_dmKbaZMvBv53tiqkZ141C46ZjwPELt9HMHDEq2ysYy_DQ/exec";

let sessionToken = "";
let courseSheet = "";
let studentId = "";
let passwordSetupToken = "";
let passwordSetupPurpose = "";


/* =========================
   API COMMUNICATION
   ========================= */

async function api(action, data = {}) {
    if (!API_URL || API_URL.includes("PASTE_YOUR_APPS_SCRIPT")) {
        throw new Error(
            "Configure your Google Apps Script Web App URL in script.js."
        );
    }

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

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The server returned an invalid response. Check your Apps Script deployment."
        );
    }

    return result;
}


/* =========================
   USER MESSAGES
   ========================= */

function alertBox(elementId, message, type = "danger") {
    const container = document.getElementById(elementId);
    if (!container) return;

    const alert = document.createElement("div");
    alert.className = `alert alert-${type} py-2`;
    alert.textContent = String(message);

    container.replaceChildren(alert);
}

function clearAlert(elementId) {
    const container = document.getElementById(elementId);
    if (container) container.replaceChildren();
}

function setButtonLoading(button, loading, loadingText, normalText) {
    button.disabled = loading;
    button.textContent = loading ? loadingText : normalText;
}


/* =========================
   LOAD COURSE / SECTION LIST
   ========================= */

async function loadCourses() {
    const courseSelect = document.getElementById("course");

    try {
        const data = await api("getCourses");

        if (data.error) {
            throw new Error(data.error);
        }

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

        if (!data.courses || data.courses.length === 0) {
            alertBox(
                "loginAlert",
                "No courses or sections are currently available.",
                "warning"
            );
        }
    } catch (error) {
        courseSelect.replaceChildren();

        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Could not load courses";
        courseSelect.appendChild(option);

        alertBox(
            "loginAlert",
            error.message || "Could not load courses."
        );
    }
}


/* =========================
   OPEN STUDENT PORTAL
   ========================= */

function enterPortal(data) {
    if (!data || !data.sessionToken || !data.student) {
        throw new Error(
            "The server did not return a valid student session."
        );
    }

    sessionToken = data.sessionToken;
    passwordSetupToken = "";
    passwordSetupPurpose = "";

    document.getElementById("loginPanel").classList.add("d-none");
    document.getElementById("passwordSetupPanel").classList.add("d-none");
    document.getElementById("resultPanel").classList.remove("d-none");

    renderStudent(data.student);
    clearAlert("pwAlert");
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
            "Select your course and enter Student ID and password."
        );
        return;
    }

    const button = document.getElementById("passwordLogin");

    setButtonLoading(
        button,
        true,
        "Signing in...",
        "Sign in with Password"
    );

    try {
        clearAlert("loginAlert");

        const data = await api("passwordLogin", {
            courseSheet,
            studentId,
            password
        });

        if (data.error) {
            alertBox("loginAlert", data.error);

            if (data.passwordSetupRequired) {
                alertBox(
                    "loginAlert",
                    "You have not created a password yet. Use Telegram OTP to create one.",
                    "warning"
                );
            }

            return;
        }

        enterPortal(data);

    } catch (error) {
        alertBox(
            "loginAlert",
            error.message || "Unable to sign in. Try again."
        );

    } finally {
        setButtonLoading(
            button,
            false,
            "",
            "Sign in with Password"
        );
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

    setButtonLoading(
        button,
        true,
        "Sending OTP...",
        "Continue with Telegram OTP"
    );

    try {
        clearAlert("loginAlert");
        clearAlert("setupAlert");

        /*
         * Backend automatically selects:
         * SETUP = student has no password.
         * RESET = student already has a password.
         */
        const data = await api("requestOtp", {
            courseSheet,
            studentId
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
            return;
        }

        passwordSetupPurpose = data.purpose || "";

        alertBox(
            "loginAlert",
            data.message || "OTP sent to your verified Telegram account.",
            "success"
        );

        document.getElementById("otpArea").classList.remove("d-none");
        document.getElementById("otp").value = "";
        document.getElementById("otp").focus();

    } catch (error) {
        alertBox(
            "loginAlert",
            error.message || "Network error. Try again."
        );

    } finally {
        setButtonLoading(
            button,
            false,
            "",
            "Continue with Telegram OTP"
        );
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

    setButtonLoading(
        button,
        true,
        "Verifying...",
        "Verify OTP"
    );

    try {
        const data = await api("verifyOtp", {
            courseSheet,
            studentId,
            otp,
            purpose: passwordSetupPurpose
        });

        if (data.error) {
            alertBox("loginAlert", data.error);
            return;
        }

        if (!data.passwordSetupRequired || !data.passwordSetupToken) {
            alertBox(
                "loginAlert",
                "OTP was verified, but the password setup token was not returned."
            );
            return;
        }

        passwordSetupToken = data.passwordSetupToken;
        passwordSetupPurpose = data.purpose || passwordSetupPurpose;

        document.getElementById("loginPanel").classList.add("d-none");

        document.getElementById("passwordSetupPanel")
            .classList.remove("d-none");

        const isReset = passwordSetupPurpose === "RESET";

        document.getElementById("passwordSetupTitle").textContent =
            isReset ? "Reset Your Password" : "Create Your Password";

        document.getElementById("passwordSetupMessage").textContent =
            isReset
                ? "Your identity has been verified. Create a new password for your account."
                : "Your identity has been verified. Create a password to access your results in the future.";

        document.getElementById("setupNewPassword").value = "";
        document.getElementById("confirmPassword").value = "";

        clearAlert("setupAlert");

        document.getElementById("setupNewPassword").focus();

    } catch (error) {
        alertBox(
            "loginAlert",
            error.message || "OTP verification failed."
        );

    } finally {
        setButtonLoading(
            button,
            false,
            "",
            "Verify OTP"
        );
    }
}


/* =========================
   COMPLETE FIRST PASSWORD SETUP
   OR PASSWORD RECOVERY
   ========================= */

async function handleCompletePasswordSetup() {
    const newPassword =
        document.getElementById("setupNewPassword").value;

    const confirmPassword =
        document.getElementById("confirmPassword").value;

    if (!passwordSetupToken) {
        alertBox(
            "setupAlert",
            "Your password setup session is missing. Request a new OTP."
        );
        return;
    }

    if (newPassword.length < 8) {
        alertBox(
            "setupAlert",
            "Password must contain at least 8 characters."
        );
        return;
    }

    if (newPassword !== confirmPassword) {
        alertBox(
            "setupAlert",
            "The passwords do not match."
        );
        return;
    }

    const button = document.getElementById("completePasswordSetup");

    setButtonLoading(
        button,
        true,
        "Saving password...",
        "Save Password and Continue"
    );

    try {
        const data = await api("completePasswordSetup", {
            passwordSetupToken,
            newPassword
        });

        if (data.error) {
            alertBox("setupAlert", data.error);
            return;
        }

        alertBox(
            "setupAlert",
            data.message || "Password saved successfully.",
            "success"
        );

        enterPortal(data);

    } catch (error) {
        alertBox(
            "setupAlert",
            error.message || "Could not save your password. Try again."
        );

    } finally {
        setButtonLoading(
            button,
            false,
            "",
            "Save Password and Continue"
        );
    }
}


/* =========================
   DISPLAY STUDENT PROFILE
   ========================= */

function renderStudent(student) {
    const profileData = student.profile || {};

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
    const assessmentBody =
        document.getElementById("assessmentRows");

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
    const newPassword =
        document.getElementById("newPassword").value;

    if (newPassword.length < 8) {
        alertBox(
            "pwAlert",
            "Password must contain at least 8 characters."
        );
        return;
    }

    const button = document.getElementById("changePassword");

    setButtonLoading(
        button,
        true,
        "Updating...",
        "Update Password"
    );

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
        alertBox(
            "pwAlert",
            error.message || "Could not update password."
        );

    } finally {
        setButtonLoading(
            button,
            false,
            "",
            "Update Password"
        );
    }
}


/* =========================
   LOGOUT
   ========================= */

async function handleLogout() {
    const button = document.getElementById("logout");

    setButtonLoading(
        button,
        true,
        "Logging out...",
        "Logout"
    );

    try {
        const data = await api("logout", {
            sessionToken
        });

        if (data.error) {
            alertBox("pwAlert", data.error);

            setButtonLoading(
                button,
                false,
                "",
                "Logout"
            );

            return;
        }

        sessionToken = "";
        window.location.reload();

    } catch (error) {
        alertBox(
            "pwAlert",
            error.message || "Logout failed. Try again."
        );

        setButtonLoading(
            button,
            false,
            "",
            "Logout"
        );
    }
}


/* =========================
   EVENT LISTENERS
   ========================= */

document.getElementById("passwordLogin")
    .addEventListener("click", handlePasswordLogin);

document.getElementById("sendOtp")
    .addEventListener("click", handleSendOtp);

document.getElementById("verifyOtp")
    .addEventListener("click", handleVerifyOtp);

document.getElementById("completePasswordSetup")
    .addEventListener("click", handleCompletePasswordSetup);

document.getElementById("changePassword")
    .addEventListener("click", handleChangePassword);

document.getElementById("logout")
    .addEventListener("click", handleLogout);


/* =========================
   APPLICATION INITIALIZATION
   ========================= */

loadCourses();
