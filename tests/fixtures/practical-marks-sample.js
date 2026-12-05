const marksData = {
  "ALICE SHARMA": 26,
  "BOB VERMA": "ab",
  "CHARLIE PATEL": 34,
  "DIYA NAIR": 31,
  "ETHAN RAO": "ab",
};

document.querySelectorAll("table tbody tr").forEach((row) => {
  const studentCell = row.querySelector("td:nth-child(5)");
  if (!studentCell) return;

  const studentName = studentCell.innerText.trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(marksData, studentName)) {
    console.warn("Student not found in marksData:", studentName);
    return;
  }

  const totalMarksOrStatus = marksData[studentName];
  const inputs = row.querySelectorAll("input[type='text']");
  const absentCheckbox = row.querySelector("input[type='checkbox']");

  if (totalMarksOrStatus === "ab") {
    if (absentCheckbox) absentCheckbox.checked = true;
    inputs.forEach((input) => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return;
  }

  if (absentCheckbox) absentCheckbox.checked = false;
  const totalMarks = Number(totalMarksOrStatus);
  if (Number.isNaN(totalMarks)) {
    console.error("Invalid marks for student:", studentName, totalMarksOrStatus);
    return;
  }

  const co1Questions = [10, 10];
  const co2Questions = [10, 10];
  const co1OperationalCap = 16;
  const co1Capacity = co1Questions.reduce((sum, q) => sum + q, 0);
  const co2Capacity = co2Questions.reduce((sum, q) => sum + q, 0);

  let co1Marks = Math.floor(totalMarks * 0.5);
  co1Marks = Math.min(co1Marks, co1OperationalCap, co1Capacity);
  const co2Marks = Math.min(totalMarks - co1Marks, co2Capacity);

  const distributeMarks = (marksToDistribute, questionsMaxMarks) => {
    let remaining = Math.max(0, marksToDistribute);
    const numQuestions = questionsMaxMarks.length;
    const distributed = new Array(numQuestions).fill(0);
    const totalCapacity = questionsMaxMarks.reduce((sum, cap) => sum + cap, 0);
    remaining = Math.min(remaining, totalCapacity);

    let attempts = 0;
    const maxAttempts = remaining * numQuestions * 2 + 10;
    while (remaining > 0 && attempts < maxAttempts) {
      const index = Math.floor(Math.random() * numQuestions);
      if (distributed[index] < questionsMaxMarks[index]) {
        const canAssign = questionsMaxMarks[index] - distributed[index];
        const assignAmount = Math.min(remaining, canAssign);
        if (assignAmount > 0) {
          distributed[index] += assignAmount;
          remaining -= assignAmount;
        }
      }
      attempts++;
    }
    for (let i = 0; i < numQuestions && remaining > 0; i++) {
      const canAssign = questionsMaxMarks[i] - distributed[i];
      const assignAmount = Math.min(remaining, canAssign);
      if (assignAmount > 0) {
        distributed[i] += assignAmount;
        remaining -= assignAmount;
      }
    }
    return distributed;
  };

  const co1Distribution = distributeMarks(co1Marks, co1Questions);
  const co2Distribution = distributeMarks(co2Marks, co2Questions);

  const finalMarks = [
    co1Distribution[0] || 0,
    co2Distribution[0] || 0,
    co1Distribution[1] || 0,
    co2Distribution[1] || 0,
  ];

  inputs.forEach((input, index) => {
    input.value = index < finalMarks.length ? finalMarks[index] : 0;
    const keyChar = String(finalMarks[index] ?? "0").slice(0, 1) || "0";
    input.dispatchEvent(new Event("focus", { bubbles: true }));
    input.dispatchEvent(new Event("keydown", { bubbles: true, key: keyChar }));
    input.dispatchEvent(new Event("keyup", { bubbles: true, key: keyChar }));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("blur", { bubbles: true }));
  });
});

alert("Marks filling process completed! Review console for any warnings.");
