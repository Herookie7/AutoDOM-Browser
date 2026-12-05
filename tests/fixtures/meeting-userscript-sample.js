// ==UserScript==
// @name         Auto Fill Mentoring Form & Process Students
// @namespace    https://erp.example.edu/userscripts
// @version      3.0
// @description  Automates filling the mentoring form and processing all students
// @author       Anoop Sunarthy
// @match        *://erp.example.edu/AdminPanel/Mentoring/MEN_StudentMentoring/MEN_StudentMentoring_StaffDashBoard.aspx
// @match        *://erp.example.edu/AdminPanel/Mentoring/MEN_StudentMentor/MEN_StudentMentorObservation.aspx*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    setTimeout(() => {
        if (window.location.pathname.includes("MEN_StudentMentoring_StaffDashBoard.aspx")) {
            console.log("On Student List Page - Finding next 'Mentoring Meeting' Button...");

            let mentoringButtons = document.querySelectorAll("a.btn.green.btn-circle.btn-xs");
            let lastStudentIndex = parseInt(sessionStorage.getItem("lastProcessedIndex")) || 0;

            if (lastStudentIndex < mentoringButtons.length) {
                let button = mentoringButtons[lastStudentIndex];
                if (button.getAttribute("data-original-title") === "Mentoring Meeting") {
                    console.log(`Clicking 'Mentoring Meeting' for student #${lastStudentIndex + 1}`);
                    sessionStorage.setItem("lastProcessedIndex", lastStudentIndex + 1);
                    button.click();
                }
            } else {
                console.log("All students processed.");
                sessionStorage.removeItem("lastProcessedIndex");
            }
        } else if (window.location.pathname.includes("MEN_StudentMentorObservation.aspx")) {
            console.log("On Mentoring Form Page - Filling Fields...");

            let dateField = document.querySelector("#ctl00_cphPageContent_dtpDateofMentoring");
            let issuesField = document.querySelector("#ctl00_cphPageContent_txtIssuedDiscussed");
            let saveButton = document.querySelector("#ctl00_cphPageContent_btnSaveSecondInstance");
            let parentYesRadio = document.querySelector("#ctl00_cphPageContent_rbYes");
            let meetingAgenda = document.querySelector("#ctl00_cphPageContent_txtMentoringMeetingAgenda");

            if (dateField && issuesField && saveButton && parentYesRadio) {
                dateField.value = "10-02-2025 04:20 PM";
                issuesField.value = "Discuss student progress, MST1 marks, and attendance";
                meetingAgenda.value = "Discuss student progress, MST1 marks, and attendance";

                parentYesRadio.checked = true;
                parentYesRadio.dispatchEvent(new Event('change', { bubbles: true }));

                setTimeout(() => {
                    saveButton.click();
                    setTimeout(() => {
                        let yesButton = [...document.querySelectorAll("button")].find((btn) => btn.innerText.includes("Yes"));
                        if (yesButton) {
                            yesButton.click();
                            setTimeout(() => {
                                window.location.href = "https://erp.example.edu/AdminPanel/Mentoring/MEN_StudentMentoring/MEN_StudentMentoring_StaffDashBoard.aspx";
                            }, 3000);
                        } else {
                            console.error("Yes button not found.");
                        }
                    }, 2000);
                }, 2000);
            } else {
                console.error("Form fields not found.");
            }
        }
    }, 2000);
})();
