---
"@assistant/api": minor
"@ngriffin_uk/polychat-schemas": minor
"@ngriffin_uk/polychat-library-client": minor
"@ngriffin_uk/polychat-library-react": patch
---

The API reference at `/openapi` now describes the successful response of every endpoint, and the web and iOS apps use clients generated from it.

Fixed along the way:

- On iOS, scrolling up in a long conversation loads the earlier messages.
- On iOS, turning the Discover evening edition on or off is saved, calendar sharing works again and background tasks show their titles.
- The teammate marketplace can be filtered by tag, limited and paged, and featured teammates appear.
- Your task list leaves out finished tasks unless you ask for them.
