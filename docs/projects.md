# 🔨 Projects

Something to build or redo in the garden, with what it cost, how it looked and what to remember in a few years. It is an easy archive: one budget figure, photos, receipts, notes. No steps, deadlines or shopping lists.

> The pictures of the shed, the trench and the hedge on this page are **computer-made** (`scripts/demo_photos`). The screens are the real panel.

## Switch it on

*More → 🧩 Modules and shortcuts → 🔨 Projects*. It is off until you choose it, for the whole house. Then *More → 🔨 Projects*. Switching it off hides the page and keeps the data.

![The list on a computer: in progress, on hold, one day, finished, abandoned](images/pc-projects.jpg)

| Status | What it is for |
|---|---|
| 💡 One day… | An idea with a rough cost; the list adds them up |
| 🔨 In progress | On top, with 📸 Photo and ＋ Expense at hand |
| ⏸ On hold | Stopped for a long time, with the reason if you want |
| ✔ Finished | Cost, duration, before and after |
| ✕ Abandoned | Keeps its photos and what you spent |

Any of them can go back to *In progress*: photos, expenses, notes and the first day stay, and the reason of the stop goes to the notes.

## 1. The tool shed: before, after, and two years later

| The lawn | The base | The frame |
|---|---|---|
| ![Empty lawn](images/demo-projects/shed-1.jpg) | ![Slabs laid](images/demo-projects/shed-2.jpg) | ![Wooden frame](images/demo-projects/shed-3.jpg) |
| **The walls** | **Finished** | **Two years later** |
| ![Boards halfway up](images/demo-projects/shed-4.jpg) | ![Finished shed](images/demo-projects/shed-5.jpg) | ![The shed with flowers](images/demo-projects/shed-6.jpg) |

- Two viewpoints are ready: *Overview* (always the same spot) and *Details* (a label, a sketch, a joint). *Viewpoints* renames them or adds others.
- The **caption** of a photo is its memory: a picture of the tin with "The stain, for next time" is what you look for two years later.
- *Finished* shows the first and the last photo of the same viewpoint, the cost, the days from start to end, a timelapse and the comparison.
- **After the end** takes the new photos and the new coat of stain. That money stays next to the project, not in its cost.
- The drill bought for the job is a tool: record it under *Tools*, it will serve again.

![The page of the finished shed](images/pc-project.jpg)

## 2. The irrigation: what is under the lawn

<img src="images/phone-project.jpg" width="260" alt="The project: budget, photos, expenses"> <img src="images/phone-project-camera.jpg" width="260" alt="The camera with the previous photo in transparency"> <img src="images/phone-project-expense.jpg" width="260" alt="A new expense with the photo of the receipt">

- *📸 Photo* opens the camera with the **previous photo in transparency**: line up the fence and the bed, shoot. Here the open trench shows through the closed lawn, so in five years you know where the tube is.
- *＋ Expense* asks the amount and what it was; the **photo of the receipt** is optional. Like every picture it waits on the phone if the shop has no signal.
- The bar turns orange over the budget. Nothing notifies you.
- Link the project to one or more **zones**, now or later: it then shows on the page of the zone.

## 3. The hedge: plants, money and the ones that died

| Planting day | Spring | Summer |
|---|---|---|
| ![Young hedge with stakes](images/demo-projects/hedge-2.jpg) | ![Hedge in spring](images/demo-projects/hedge-3.jpg) | ![Hedge in summer](images/demo-projects/hedge-4.jpg) |

- The plants are plants of your garden, with their diary. An expense already recorded for them can be given to the project in its form (*Expenses → the expense → Project*): it counts once in the year's total.
- The replaced plant goes *After the end*, so you still know what the hedge itself cost.

## An old project

*New project* → status *Finished*, with its two dates. *📸 Photo → 🖼️ Gallery* takes several pictures at once, each on the day of its file; tap a photo to correct its day or write its caption.

## Good to know

- **Deleting** a project deletes its photos; its expenses stay in the list. To keep everything, mark it *Abandoned*.
- Projects are in the backup, photos and receipts in the `.zip` one. They create no entities in Home Assistant.
- Services: `add_project`, `update_project`, `delete_project`; `add_expense` and `update_expense` take `project_id` and `upkeep`.
