---
name: grocery
description: >
  Use this skill when adding to, reading, or checking off Beacon grocery and
  shopping lists through Home Assistant to-do lists, including AnyList lists.
triggers:
  - beacon grocery
  - grocery list
  - shopping list
  - add to the list
  - check off item
  - beacon list
---

# Beacon Grocery Lists

## Overview

Beacon's Grocery view shows Home Assistant to-do (`todo.*`) lists, which include AnyList lists exposed as `todo.anylist_*`. The MCP list tools work on those same Home Assistant to-do entities, so an item you add shows up in Beacon's Grocery view.

## Tools

There are four list tools. All take `list_name`.

| Tool | Extra input | What it does |
|------|-------------|--------------|
| `beacon_add_list_item` | `item` | Adds an item |
| `beacon_get_list_items` | — | Returns `{ entity_id, items }` with every item on the list |
| `beacon_check_item` | `item` | Marks the item completed |
| `beacon_uncheck_item` | `item` | Marks it as needs_action again |

### Choosing the list

`list_name` can be an entity ID (`todo.shopping_list`, or just `shopping_list`) or a friendly name such as `grocery`. Matching is an exact entity ID first, then a case-insensitive match on the friendly name or entity ID, and the first match wins. Unavailable lists are ignored. If nothing matches, the error lists the available list names, so read it and retry with one of them.

If the family has more than one list (for example "Grocery" and "Costco"), ask which one they mean before adding.

### Checking items off

`item` is the item text exactly as it appears on the list. Call `beacon_get_list_items` first when you are not sure of the spelling.

## Example

```
beacon_add_list_item
  list_name: "grocery"
  item: "Milk"

beacon_get_list_items
  list_name: "grocery"
```

## What these tools do not cover

- **Grocy.** Beacon can show a Grocy list and Grocy dashboard cards, but it writes to Grocy through its own Home Assistant Grocy services, not the to-do services. There is no MCP tool for the Grocy list, the expiring-products card, or the low-stock card.
- **Recipes and meal ingredients.** "Add ingredients to grocery list" is a button in the Beacon app. There is no MCP tool for it. Add each ingredient with `beacon_add_list_item` instead.
- **Quantities, categories, and removing items.** The tools add, read, check, and uncheck only. They cannot delete an item, edit its text, or set a quantity.
- **Magic Import.** Adding items from a photo, PDF, or pasted text is done in the Beacon app, not through MCP. Magic Import is processed by your Home Assistant conversation/AI Task agent.

Voice: the voice API (`POST /beacon-action/voice`) also understands `add <item> to <list>` and `mark <item> as done`, with no LLM needed. See the AI Integration reference.

## Docs

- [Grocery](https://beaconfamily.app/docs/features/grocery/)
- [AI Integration](https://beaconfamily.app/docs/reference/ai-integration/)
