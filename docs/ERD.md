# Initial ERD proposal
Entities: users, trips, cases, messages, found_items, reservations, case_history.
Relationships: passenger creates cases; case references trip; case can be assigned to support agent; case has messages/history; driver registers found items linked to trip; reservation links case, found item and passenger.
This is conceptual only. Agree nullability, deletion rules, uniqueness and reservation concurrency constraints before shared migrations.
