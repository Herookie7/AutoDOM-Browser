let numbers = [
  "5550100001",
  "5550100002",
  "5550100003",
  "5550100004",
  "5550100005",
  "5550100006",
  "5550100007",
  "5550100008",
  "5550100009",
  "5550100010",
  "5550100011",
  "5550100012",
  "5550100013",
  "5550100014",
  "5550100015",
  "5550100016",
  "5550100017",
  "5550100018",
  "5550100019",
  "5550100020",
  "5550100021",
  "5550100022",
];

function getInputBox() {
  return document.querySelector("div[contenteditable='true'][role='textbox']");
}

async function clearInput(inputBox) {
  inputBox.focus();
  document.execCommand("selectAll", false, null);
  document.execCommand("delete", false, null);
  inputBox.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

async function typeNumber(inputBox, number) {
  await clearInput(inputBox);
  for (let char of number) {
    let event = new KeyboardEvent("keydown", { key: char, bubbles: true });
    inputBox.dispatchEvent(event);
    document.execCommand("insertText", false, char);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  inputBox.dispatchEvent(new Event("input", { bubbles: true }));
}

async function addMembers() {
  let inputBox = getInputBox();
  if (!inputBox) {
    console.log("Error: Add member input box not found.");
    return;
  }

  for (let num of numbers) {
    await typeNumber(inputBox, num);
    await new Promise((resolve) => setTimeout(resolve, 2000));

    let contact = document.querySelector(`span[title*='${num.slice(-4)}']`);
    if (contact) {
      contact.click();
      console.log("Added:", num);
    } else {
      console.log("Failed to add:", num);
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

addMembers();
