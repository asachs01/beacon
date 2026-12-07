---
name: chore-status
description: Show today's chore completion status for the family
arguments: []
---

# Chore Status

Show which chores are done and which are still pending for today.

## Steps

1. Call `beacon_list_chores` to get all chores with today's completion status (`completed_today_by` and `assigned_to_names`)
2. Group by completed vs pending
3. Show who completed what and what's still outstanding
4. If `member_balances` is present, show each child's balance (what they have earned and not yet been paid out, not only today's earnings). Children with no balance are not listed

## Example Output

```
✅ Completed:
  Make bed — Lennon, Elliott
  Feed the dog — Lennon

⬜ Pending:
  Walk the dog — assigned to Lennon, Elliott
  Clean room — assigned to Lennon (weekly, due today)

💰 Balances: Lennon $2.50, Elliott $0.50
```
