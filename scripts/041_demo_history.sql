-- 041: two earlier, finished cycles of sample data for the demo school (requirement M1; task 38).
--
-- The demo school had one cycle, Fall 2025, so /admin's cycle picker (task 30) had one option and nothing changed
-- from one cycle to another. This script adds two earlier cycles, both `complete`, each with approved pairings and
-- one submitted record per pairing, and puts the same rows into the nightly reset's snapshot (demo_baseline), so
-- reset_demo() keeps them. reset_demo() itself is not changed: it already rebuilds the school's cycles, pairings and
-- conversation logs from demo_baseline.
--
--   Fall 2024    2024-09-03 to 2024-12-20, 2024-25, priority "Belonging"            18 pairings, 18 records
--   Spring 2025  2025-01-21 to 2025-05-30, 2024-25, priority "Assessment Literacy"  26 pairings, 26 records
--   Fall 2025    unchanged: active, the latest end date, so the current cycle everywhere  34 / 33
--
-- Totals after: 3 cycles, 78 pairings, 77 conversation logs. What /admin shows per cycle (51 teachers; C5's
-- counting rules, 029/037; 028's alignment), every school-wide count shown, none "fewer than 5" (P1, P14):
--
--                 visits  hosted  visited  debrief  complete   aligned to the priority
--   Fall 2024       18      18      18       18        8       7 of 18 (39%)
--   Spring 2025     26      26      26       26       12      13 of 26 (50%)
--   Fall 2025       33      32      33       32       14      10 of 33 (30%)
--
-- Records per domain: Fall 2024 CLASSROOM 8, COMMUNICATION 5, PLANNING 5; Spring 2025 ASSESSMENT 10, CLASSROOM 6,
-- COMMUNICATION 5, PLANNING 5 (concern_domain_counts() hides none; a domain with no records has no row). Department
-- cells stay hidden, as for Fall 2025: every department has fewer than 10 teachers (037).
--
-- The rows:
--   * Fixed ids, prefix d3300000-0041-: cycles ...-000000000001 (Fall 2024) and ...-000000000002 (Spring 2025);
--     pairings ...-00000000C0NN and records ...-00000001C0NN (C = cycle 1 or 2, NN = 01-26; record NN = its
--     pairing's NN). No random(): the script is deterministic and its rows can be checked by id.
--   * Pairings are between teachers only (task 37: never a lead), arranged as short chains (A hosts B, then B
--     hosts C) plus a few single pairs, nobody twice in a cycle, so C4's key holds. All but one cross departments.
--     Priya Shah (the demo teacher) visits Hannah King in Fall 2024 and hosts Ethan Johnson in Spring 2025.
--     Amelia Chen (the developer's teacher login) is left out, so that login still sees one pairing and one log.
--   * approved_by is Morgan Reyes, the seed's sample admin and a lead of the demo school, not the demo lead Imani
--     Ellis: `npm run demo:remove` refuses to run while any pairing it does not delete has approved_by set to a
--     demo profile (scripts/setup-demo-accounts.ts), so Imani there would break it. requested_by is null and
--     created_at = approved_at, as the seed's pairings have it (the lead set the pairs up).
--   * One submitted record per pairing, written by the visitor, matching its pairing on 017's foreign key, with the
--     pairing's domain and tag, the log form's text fields, is_visit_debrief true and submitted_at = created_at
--     inside the cycle, as the seed's records are.
--
-- Preflight: either the demo school is in its seed state as 035's preflight defines it (1 / 34 / 33, no drafts,
-- no pending, 53 profiles, the two seed admins, rows equal to the snapshot, which holds 1 / 34 / 33), and then the
-- rows are added; or this script's rows are already in both public and demo_baseline, identical, and then nothing
-- is written. Anything else is refused: call reset_demo() first.
--
-- Apply on live after 040 (task 37), right after a reset_demo(). After this script the snapshot can no longer be
-- retaken by re-running 035, 027 and 038 (035's preflight expects one cycle, so it fails and changes nothing); a
-- retake needs a new script (docs/tasks/README.md rule 9). Asserts its end state; safe to re-run.
-- Test: scripts/041_verify.sql (rolled back), and 021_verify, 035_verify, 036_verify.

begin;

create temporary table _041_rows (
  cycle_no      int not null,
  nn            int not null,
  host_id       uuid not null,
  host_name     text not null,
  visitor_id    uuid not null,
  visitor_name  text not null,
  domain        text not null,
  tag           text not null,
  submitted_at  timestamptz not null,
  vision          text not null,
  strength_noted  text not null,
  more_frequently text not null,
  less_frequently text not null,
  resources       text not null,
  primary key (cycle_no, nn)
) on commit drop;

-- The ids, from the cycle number and NN.
create function pg_temp._041_cycle(c int) returns uuid language sql immutable as $$
  select format('d3300000-0041-4000-8000-%s', lpad(c::text, 12, '0'))::uuid
$$;
create function pg_temp._041_pairing(c int, nn int) returns uuid language sql immutable as $$
  select format('d3300000-0041-4000-8000-00000000%s0%s', c, lpad(nn::text, 2, '0'))::uuid
$$;
create function pg_temp._041_log(c int, nn int) returns uuid language sql immutable as $$
  select format('d3300000-0041-4000-8000-00000001%s0%s', c, lpad(nn::text, 2, '0'))::uuid
$$;

-- Fall 2024 (cycle 1), priority Belonging. Chains: 01-02, 03-04, ..., 15-16 (the middle person hosts in the even
-- pairing and visits in the odd one); 17 and 18 are single pairs. The visitor writes each record.
insert into _041_rows values
  (1, 1, '571d6fb4-072a-59d0-95db-fe955f995f4a', 'Owen Perez', 'a1f4145c-6325-58d6-a5d0-fcf7aa671899', 'Hannah King',
   'CLASSROOM', 'Classroom Routines', '2024-10-03 19:15+00',
   'Owen wants lab days to start on time without him having to raise his voice.',
   'Materials are on the benches before the bell and every group has a named runner. The first instruction was given at minute two.',
   'The countdown on the board for clean-up. Students watched it instead of him.',
   'Answering questions at the side bench while everyone else waits. The queue grew the longer he stayed.',
   'He is sharing his runner roles. I am sending him the song I use to time transitions.'),
  (1, 2, 'a1f4145c-6325-58d6-a5d0-fcf7aa671899', 'Hannah King', 'd3300000-0000-4000-8000-000000000002', 'Priya Shah',
   'CLASSROOM', 'Belonging', '2024-10-17 20:40+00',
   'Hannah wants every student to have spoken in the target language before the first ten minutes are up, including the ones who would rather not.',
   'She learns one thing about each student and uses it in the warm-up: the question about weekend football went to the kid who plays it. Nobody was asked to perform; they were asked about themselves, and they answered.',
   'Partner rehearsal before anyone speaks to the room. Students said it to one person first, then said it again louder. I want that before my lab-result shares.',
   'Correcting grammar mid-sentence during the warm-up. Twice a student stopped halfway and didn''t start again.',
   'She is lending me her seating chart with the notes column. I am sending her the lab-partner rotation I use so nobody is stuck with the same partner for a whole unit.'),
  (1, 3, 'a116a0ab-d0a8-5da4-819d-bfcb68150480', 'Daniel Roberts', '2cbfe0db-d349-53c3-8a2c-79becbe7cea7', 'Wyatt Lewis',
   'COMMUNICATION', 'Belonging', '2024-10-08 18:30+00',
   'Daniel wants the students who sit out to still belong to the lesson.',
   'Everyone on the bench gets a job: timekeeper, scorer, coach for one team. Nobody sat out of the class, only out of the running.',
   'Using names, not pointing, when he hands the jobs out.',
   'Reading fitness test scores aloud. Two students went quiet for the rest of the period.',
   'He is sending me his role cards. I am going to try a version for seminar days.'),
  (1, 4, '2cbfe0db-d349-53c3-8a2c-79becbe7cea7', 'Wyatt Lewis', '61cde6f8-9224-5e92-bdbc-a8194ba3505e', 'Audrey Garcia',
   'COMMUNICATION', 'Belonging', '2024-10-24 19:05+00',
   'Wyatt wants every student to find someone like them in the history he teaches.',
   'He opened with a letter written by a teenager the same age as the class. They read it twice without being asked.',
   'Asking students whose voices are missing from the source set. Their answers were sharper than the textbook''s.',
   'A long lecture before the source work. Two of my students had checked out before the documents came round.',
   'I am sharing the read-aloud supports I use. He is passing on his source list for the spring unit.'),
  (1, 5, '54d4354e-0f7d-534d-a1be-b10d4d45f6c1', 'Harper Lopez', '155e108a-4bc4-5651-9c08-4ab9dc008ac6', 'Naomi Patel',
   'COMMUNICATION', 'Belonging', '2024-10-10 21:10+00',
   'Harper wants new students to feel like regulars by the end of their first week.',
   'She gives each new student a buddy and checks in with both of them on day three. The buddy talks first, which is the point.',
   'Telling the class what a new student is good at, with their permission.',
   'Seating new students at the back because that is where the free desks are.',
   'She is giving me her buddy checklist. I am adapting it for the changing rooms.'),
  (1, 6, '155e108a-4bc4-5651-9c08-4ab9dc008ac6', 'Naomi Patel', '47cacdf4-13e3-5148-a47e-3f304a21fcb6', 'Gabriel Baker',
   'COMMUNICATION', 'Belonging', '2024-10-29 18:45+00',
   'Naomi wants picking teams to stop being the worst part of the lesson for anyone.',
   'Teams are set before class and posted on the door, mixed by skill. Nobody stood around waiting to be chosen.',
   'The two-minute huddle where each team names a goal. Even the quiet ones had a say.',
   'Keeping the same teams for a whole unit. By week three one team had given up.',
   'She is sending me her team grid. I am sharing the critique protocol we use in the studio.'),
  (1, 7, '69d26c90-6a5e-5e2b-b105-a5c0dea9661a', 'Ava Patel', '24722a6a-e57e-5119-977d-9f2a0ae41444', 'Samuel Davis',
   'PLANNING', 'Curriculum Update', '2024-10-15 20:20+00',
   'Ava is rewriting the fractions unit around the new curriculum''s number-line approach.',
   'Her unit map shows which lessons are new, which are adapted and which she has cut. It took me ten seconds to see the shape of it.',
   'Planning the end-of-unit task first and building back from it. Every lesson I saw pointed at it.',
   'Keeping old worksheets that drill the procedure the new curriculum drops.',
   'She is sharing the unit map template. I am showing her how I keep versions of lesson files.'),
  (1, 8, '24722a6a-e57e-5119-977d-9f2a0ae41444', 'Samuel Davis', 'fa178c55-cb37-53a1-827e-1f6fa6d2275c', 'Lily Young',
   'PLANNING', 'Curriculum Update', '2024-11-05 19:35+00',
   'Samuel wants the new digital literacy standards to live inside real projects, not in a separate week.',
   'Each project brief names the two standards it covers at the top. Students could tell me why they were doing it.',
   'Short planning check-ins with the subject teachers whose topics the projects borrow.',
   'Covering every standard in every project. The briefs were getting long.',
   'I am sending him the history research task that could carry his source-checking standard. He is drafting the brief.'),
  (1, 9, '282a0489-00b7-5d7a-b0dc-42a23525e415', 'Evelyn Anderson', '78854f62-1924-55ff-a10a-81376a5b4d3c', 'Leo Moore',
   'CLASSROOM', 'Classroom Routines', '2024-10-22 18:50+00',
   'Evelyn wants the first five minutes of every lesson to run without her.',
   'The do-now is always in the same place and the same format, and students start before she speaks. She uses the time to greet the latecomers.',
   'Rotating which student reads the do-now answer aloud.',
   'Changing the do-now format mid-unit. Students hesitated the one day she did.',
   'She is sharing a term of do-now slides. I am sending her my bell-work tracker.'),
  (1, 10, '78854f62-1924-55ff-a10a-81376a5b4d3c', 'Leo Moore', 'f5c950dd-6e98-5a82-9975-fbbc653efc90', 'Zoe Sanchez',
   'CLASSROOM', 'Classroom Routines', '2024-11-12 20:05+00',
   'Leo wants practical work to be safe enough that he can stop hovering.',
   'His safety briefing is a thirty-second picture quiz, not a lecture. Students had to point at the hazard before they touched anything.',
   'Letting group leads sign off the set-up before he checks it.',
   'Collecting the goggles himself at the end. It cost him the last five minutes of the lesson.',
   'He is sending me the picture quiz format. I am going to try it for vocabulary.'),
  (1, 11, '86094eba-45f5-5a9e-a0bc-52bd698b8312', 'Caleb Nguyen', 'afdc7beb-c09b-54a7-8ecb-28534f521afc', 'Noah Nguyen',
   'PLANNING', 'Curriculum Update', '2024-11-07 19:40+00',
   'Caleb wants support plans written alongside the new units, not added after they start.',
   'He reads each unit draft and marks the three lessons where the students he supports are most likely to get stuck. He was right about all three of mine.',
   'Meeting subject teachers in the planning week rather than the first week of teaching.',
   'Separate resources for supported students. His adapted version of my task was better for everyone.',
   'He is sending his margin notes on my unit. I am giving him early drafts from now on.'),
  (1, 12, 'afdc7beb-c09b-54a7-8ecb-28534f521afc', 'Noah Nguyen', 'b76edea4-a5dc-5c72-9171-9d81991965f7', 'Aria Hill',
   'PLANNING', 'Curriculum Update', '2024-11-21 18:25+00',
   'Noah wants the new geometry unit to have one lesson a week where students make something.',
   'His lessons come in pairs: one to learn the idea, one to use it. The second lesson was where students got excited.',
   'Showing last year''s student work as the model.',
   'Squeezing the making lessons when the calendar is short. They were the first thing to go.',
   'I am helping him plan a tessellation project with the art room. He is sending me his weekly planner.'),
  (1, 13, 'fb351a01-3757-5ff8-8d75-295ca2958f73', 'Julian Hall', 'e87acd38-2535-59d3-84c2-40c907abdaa2', 'Sofia Thompson',
   'CLASSROOM', 'Classroom Routines', '2024-11-14 20:55+00',
   'Julian wants discussion days to have the same reliable shape as lecture days.',
   'He posts the question, the roles and the time limit before anyone sits down. Nobody asked what they were supposed to be doing.',
   'The timer on the board. Groups paced themselves without him.',
   'Joining one group and staying. The other groups stalled until he moved on.',
   'He is sending me his discussion role cards. I am sharing the claim-evidence frame we use for lab conclusions.'),
  (1, 14, 'e87acd38-2535-59d3-84c2-40c907abdaa2', 'Sofia Thompson', 'f94d9ecf-1e5e-5cd7-bdf6-2feff865617c', 'Mason Davis',
   'CLASSROOM', 'Classroom Routines', '2024-12-03 19:10+00',
   'Sofia wants students to put equipment away as carefully as they get it out.',
   'Every tray has a photo of how it should look when packed. Students checked their own trays against it.',
   'A minute at the end for groups to check a neighbour''s tray.',
   'Packing away while she is still setting the homework. Half the room missed it.',
   'She is sharing her tray photos. I am trying the same idea for the class library.'),
  (1, 15, '1d8c1576-f4b8-5dbd-bcf2-f75aea8fdcc6', 'Layla Adams', '2562b46a-7ec9-5fdf-8967-254e6a4060b0', 'Ryan Johnson',
   'COMMUNICATION', 'Belonging', '2024-11-19 21:00+00',
   'Layla wants every student''s work on the walls at least once a term, not only the best pieces.',
   'She changes the display weekly and writes one line beside each piece about what the student tried. Students stopped to read each other''s notes.',
   'Asking students to choose which of their pieces goes up.',
   'Displaying only finished work. Some of the most interesting pieces were the drafts.',
   'She is sending me her display rota. I am sharing a list of students who would love a turn.'),
  (1, 16, '2562b46a-7ec9-5fdf-8967-254e6a4060b0', 'Ryan Johnson', '42fdd57e-a332-5f8d-81c6-9c2410e4ae5d', 'Isabella Martinez',
   'CLASSROOM', 'Belonging', '2024-12-05 18:35+00',
   'Ryan wants students in the support room to feel part of their main classes, not visitors to them.',
   'He keeps a copy of every class''s seating plan, so a student coming back from support walks straight to a seat that is theirs.',
   'Sending the main teacher one line about what the student did well in support.',
   'Pulling students out mid-lesson. Coming back was harder for them than being away.',
   'He is sharing his note format. I am sending him my lesson plans a week ahead so he can time the pull-outs.'),
  (1, 17, 'ec5c0f17-1231-50f7-9d9c-7ea756f7d91a', 'Elena Chen', '3eb3220d-8f66-59f7-9ac1-f39e534172f0', 'Mateo Wright',
   'PLANNING', 'Curriculum Update', '2024-11-26 19:50+00',
   'Elena is rebuilding the intro coding unit so it starts with something students want to make.',
   'The first lesson ends with a working program, however small. Students left with something to show.',
   'Teaching the new curriculum''s vocabulary inside the project, not all up front.',
   'Three tutorials before the first build. She is cutting it to one.',
   'She is sending me the project brief. I am sharing how I sequence vocabulary in a new language unit.'),
  (1, 18, 'b168e8ba-e08d-5d86-9bd5-ebc56967997c', 'Ella Jackson', '0bd955de-d9b2-526d-80e1-7e96269ec991', 'Logan Wilson',
   'CLASSROOM', 'Classroom Routines', '2024-12-10 20:15+00',
   'Ella wants independent reading time to be independent and to be reading.',
   'Students log the page they start on and the page they finish on. She confers with three students a session and keeps notes.',
   'Two-minute book talks from students on Fridays.',
   'Letting students swap books every session. A few never got past the first chapter of anything.',
   'She is sending me her conferring template. We are building a shared book list for Year 9.');

-- Spring 2025 (cycle 2), priority Assessment Literacy. Chains: 01-02, ..., 23-24; 25 and 26 are single pairs.
insert into _041_rows values
  (2, 1, 'd3300000-0000-4000-8000-000000000002', 'Priya Shah', 'f95e4ba1-6cfc-55f4-bc69-39711c7e2330', 'Ethan Johnson',
   'ASSESSMENT', 'Assessment Literacy', '2025-03-12 21:05+00',
   'Priya wants students to know where they stand on a lab skill before the lab report is graded, not after.',
   'Her mastery check is a single sketch: draw what the graph will look like before you run the trial. Thirty seconds of walking the room and she knew which three groups to visit and why.',
   'Students scoring a sample lab write-up against the rubric before writing their own. They argued over a 2 versus a 3, and the argument was the lesson.',
   'Collecting the sketches at the end. They were most useful in the first five minutes; by the bell they were just paper to carry home.',
   'She is sharing the sample write-ups with her rubric scores on them. I am building her a three-question version of my data-analysis exit ticket, and we will compare what each one catches.'),
  (2, 2, 'f95e4ba1-6cfc-55f4-bc69-39711c7e2330', 'Ethan Johnson', '1962a5e9-6b1b-51f0-8b2a-5e967827c547', 'Thomas Brown',
   'ASSESSMENT', 'Assessment Literacy', '2025-04-01 19:20+00',
   'Ethan wants students to be able to say which skill a question is testing before they answer it.',
   'His quizzes label each question with the skill code from the unit map. Students used the codes to decide what to revise.',
   'Letting students retry two questions for full credit, with a note on what they changed.',
   'Handing quizzes back on a Friday. By Monday nobody looked at the feedback.',
   'He is sending me his skill codes. I am building the same thing for the networking unit.'),
  (2, 3, '42fdd57e-a332-5f8d-81c6-9c2410e4ae5d', 'Isabella Martinez', '3eb3220d-8f66-59f7-9ac1-f39e534172f0', 'Mateo Wright',
   'ASSESSMENT', 'Assessment Literacy', '2025-02-20 18:40+00',
   'Isabella wants Friday''s quiz to tell her what to reteach on Monday, not just who passed.',
   'She sorts the quizzes by mistake rather than by score, and plans Monday''s groups from the piles.',
   'Asking students to name their own error type before she does.',
   'One overall grade on a quiz with three different skills in it.',
   'I am sharing the error codes I use for verb endings. She is sending me her Monday grouping sheet.'),
  (2, 4, '3eb3220d-8f66-59f7-9ac1-f39e534172f0', 'Mateo Wright', 'eaaae6d2-aa33-56da-ae2a-e49814a50d78', 'Chloe Walker',
   'ASSESSMENT', 'Assessment Literacy', '2025-03-18 20:10+00',
   'Mateo wants speaking assessments to feel like a conversation, not an interrogation.',
   'He assesses in pairs: two students talk while he listens and scores both against a four-row rubric. It was relaxed and it was fast.',
   'Sharing the rubric rows in students'' own words before the assessment day.',
   'Stopping students to correct them. When he wrote it down instead, they kept going.',
   'He is giving me his paired-talk rubric. I am trying it for seminar assessments.'),
  (2, 5, 'a1f4145c-6325-58d6-a5d0-fcf7aa671899', 'Hannah King', '37d07ace-a1eb-53a8-8c9e-a21fff80c226', 'Scarlett Lee',
   'ASSESSMENT', 'Assessment Literacy', '2025-02-25 19:30+00',
   'Hannah wants students to track their own vocabulary progress across the term.',
   'Each student keeps a one-page tracker and colours in a row after each check. They knew exactly which lists they still owed her.',
   'Five-minute retakes at the start of the lesson for anyone who wants one.',
   'Long tests that mix every list. The tracker showed which list was the problem; the test didn''t.',
   'She is sending me the tracker. I am adapting it for lab skills.'),
  (2, 6, '37d07ace-a1eb-53a8-8c9e-a21fff80c226', 'Scarlett Lee', '776a9403-cf93-57e1-83bd-2d9615be3d4e', 'Lincoln Campbell',
   'ASSESSMENT', 'Assessment Literacy', '2025-03-20 18:55+00',
   'Scarlett wants written feedback that students actually act on.',
   'She writes one question in the margin instead of a comment, and the next lesson starts with ten minutes to answer it. Every student I watched wrote something back.',
   'Putting one student answer on the board and improving it together.',
   'Ticking every correct line. It took her an hour and students skipped straight to the grade.',
   'She is sharing her margin questions. I am going to try them on sketchbook feedback.'),
  (2, 7, 'd4ca0da0-e18c-5945-8236-bac42467990a', 'Violet Kim', '2ae85386-ec4c-5c24-91a4-3761325d74af', 'Lucas Brown',
   'ASSESSMENT', 'Assessment Literacy', '2025-02-27 20:45+00',
   'Violet wants assessment adjustments to be planned before the test, not negotiated on the day.',
   'She keeps one list of every student''s agreed adjustments by subject and sends it out a week before each assessment window.',
   'Checking that the adjusted paper tests the same skill as the original.',
   'Extra time as the default fix. For some students a shorter paper was the fairer change.',
   'She is sending me the list format. I am giving her my test drafts a week earlier.'),
  (2, 8, '2ae85386-ec4c-5c24-91a4-3761325d74af', 'Lucas Brown', '42b6b7ad-e241-54bc-bae6-041e34ea308e', 'Henry White',
   'ASSESSMENT', 'Assessment Literacy', '2025-03-25 19:05+00',
   'Lucas wants exam revision to start from what each student got wrong, not from page one.',
   'After the mock he gives each student their three weakest topics by marks lost, with a practice set for each.',
   'A short reflection where students rank their own topics before they see his list.',
   'Whole-class revision lessons on topics most students already know.',
   'He is sending the practice sets. I am trying the same three-topic list after our essay mock.'),
  (2, 9, 'bfaa2bea-9624-53bf-bf20-f75ecbebb7cb', 'Isaac Scott', 'e80a0a92-6c69-53ff-87cc-74a75556a971', 'Avery Harris',
   'ASSESSMENT', 'Assessment Literacy', '2025-03-04 18:20+00',
   'Isaac wants reteach groups to be set by evidence, not by who asks for help.',
   'He runs a four-question check at the start of each week and has the reteach group named before the bell.',
   'Telling students in one sentence why they are in the group.',
   'Keeping the same group all week. Two students had caught up by Wednesday.',
   'He is sharing his weekly check. I am sending him the spreadsheet I track mine in.'),
  (2, 10, 'e80a0a92-6c69-53ff-87cc-74a75556a971', 'Avery Harris', '4e4b6e39-c3e1-5e3d-87ad-fcd5744ae1bf', 'Stella Mitchell',
   'ASSESSMENT', 'Assessment Literacy', '2025-04-03 20:30+00',
   'Avery wants a practical assessment that scores the method, not only the result.',
   'Her rubric has a row for the plan, one for the method and one for the conclusion. A group with the wrong result still scored well for a careful method.',
   'Asking students to predict their score on each row before she marks it.',
   'Marking write-ups at home. Scoring at the bench while she watched was quicker and fairer.',
   'She is sending me the three-row rubric. I am adapting it for skills assessments in PE.'),
  (2, 11, 'ec5c0f17-1231-50f7-9d9c-7ea756f7d91a', 'Elena Chen', '2ace94a4-3b66-5477-a9b4-f9dd7bc65aac', 'Claire Martinez',
   'PLANNING', 'Curriculum Update', '2025-03-06 19:45+00',
   'Elena is planning the new data unit so that students collect their own data in week one.',
   'The unit opens with a survey students design about their own school, and every later lesson uses that data.',
   'A check that the data is clean before the analysis lessons start.',
   'Introducing all the spreadsheet functions at once in week two.',
   'I am going through the unit for students who need help reading the questions. She is sending me the drafts lesson by lesson.'),
  (2, 12, '2ace94a4-3b66-5477-a9b4-f9dd7bc65aac', 'Claire Martinez', 'a302bbb6-378d-59c5-8038-cfa194e92a5a', 'Sophia Garcia',
   'PLANNING', 'Assessment Literacy', '2025-04-08 18:10+00',
   'Claire wants every unit plan to name more than one way a student can show they have learned it.',
   'Her planning grid has a column for other ways to show it next to each assessment. Most rows had two options.',
   'Sharing the grid with subject teachers before they write the test.',
   'Adding the options after the test is written. Then they feel bolted on.',
   'She is sending me the grid. I am trying it on the probability unit.'),
  (2, 13, 'bb732b9e-d258-522f-89c5-e812fe1a3c40', 'Carter Allen', '1adc2310-24a8-5374-a253-aa7240245678', 'Mia Kim',
   'PLANNING', 'Assessment Literacy', '2025-03-11 20:00+00',
   'Carter wants the end-of-unit essay planned before the first lesson of the unit.',
   'He writes the essay question and the mark scheme first, then plans each lesson to teach one row of it.',
   'Showing students the mark scheme in the first week.',
   'Content lessons that feed no row of the mark scheme. He is cutting two.',
   'He is sending me his backward-planning sheet. I am showing him how I plan a maths unit from its final test.'),
  (2, 14, '1adc2310-24a8-5374-a253-aa7240245678', 'Mia Kim', 'efbda83e-cb1c-5732-812a-c20bf863e375', 'Jack Martin',
   'PLANNING', 'Assessment Literacy', '2025-04-10 19:15+00',
   'Mia wants her unit plan to show where each skill is checked, not only where it is taught.',
   'Her plan puts a small check every third lesson, and the next lesson changes depending on the result.',
   'Writing the lesson for when they didn''t get it in advance.',
   'Saving all the checking for the end-of-unit test.',
   'She is sending me her plan. I am sharing the quick-check questions I use in physics.'),
  (2, 15, 'ec258a02-f6a6-581e-a3d0-c6e5fbbea5cc', 'Liam Rivera', 'ca2cb262-5b04-5535-8ee4-81f5fb8ae75b', 'Nora Green',
   'CLASSROOM', 'Classroom Routines', '2025-03-13 18:35+00',
   'Liam wants independent practice to be quiet enough that students can think.',
   'Every practice set starts with three silent minutes. Hands go up only after the timer.',
   'Walking a fixed route round the room so every table gets a visit.',
   'Answering questions he has already answered on the board.',
   'He is sending me his practice slides. I am trying the silent start for reading tasks.'),
  (2, 16, 'ca2cb262-5b04-5535-8ee4-81f5fb8ae75b', 'Nora Green', '571d6fb4-072a-59d0-95db-fe955f995f4a', 'Owen Perez',
   'CLASSROOM', 'Classroom Routines', '2025-04-15 20:40+00',
   'Nora wants students to stay in the target language for the whole of pair work.',
   'Each pair has a card of phrases for asking for help in the language. I heard the card used three times in ten minutes.',
   'Recognising the pair that stays in the language longest.',
   'Switching to English to explain the next task.',
   'She is sending me her phrase cards. I am making one for lab talk.'),
  (2, 17, 'aa1660c9-3657-5316-9bd2-9462450509ed', 'Anthony Nelson', '282a0489-00b7-5d7a-b0dc-42a23525e415', 'Evelyn Anderson',
   'CLASSROOM', 'Belonging', '2025-04-22 19:00+00',
   'Anthony wants the studio to feel like a place students choose to be, not only a room on their timetable.',
   'Music on low, a welcome at the door, and each student''s work in progress already out on the table. They walked in and started.',
   'Inviting students to stay at lunch to finish a piece.',
   'Packing up with ten minutes to go. The last ten minutes were when they were most absorbed.',
   'He is sending me his studio routine. I am sharing how we run the lunchtime writing club.'),
  (2, 18, '282a0489-00b7-5d7a-b0dc-42a23525e415', 'Evelyn Anderson', 'bb90b03b-764b-54ee-ba79-2828edfb53fe', 'Elijah Rivera',
   'CLASSROOM', 'Classroom Routines', '2025-05-06 18:45+00',
   'Evelyn wants group work to have a clear finish line every time.',
   'Every group task ends with something she can hold up: a sentence, a list, one paragraph. Groups knew when they were done.',
   'Picking one group''s product at random to share, so every group is ready.',
   'Open discussion with nothing to produce. Those were the noisiest minutes.',
   'She is giving me her task cards. I am trying the same idea for warm-up stations.'),
  (2, 19, '580d4475-12d0-5e91-9c65-2a622a314b71', 'Grace Clark', 'a116a0ab-d0a8-5da4-819d-bfcb68150480', 'Daniel Roberts',
   'COMMUNICATION', 'Belonging', '2025-04-24 20:25+00',
   'Grace wants students who are new to English to have a real role in group work from their first week.',
   'She pairs each new student with a bilingual partner and gives them the materials role, which needs no English to do well.',
   'Labelling equipment in two languages.',
   'Asking new students to report back to the class before they are ready.',
   'She is sending me her labels. I am trying the role idea in team games.'),
  (2, 20, 'a116a0ab-d0a8-5da4-819d-bfcb68150480', 'Daniel Roberts', '1d8c1576-f4b8-5dbd-bcf2-f75aea8fdcc6', 'Layla Adams',
   'COMMUNICATION', 'Belonging', '2025-05-08 19:10+00',
   'Daniel wants students who dread PE to have one thing in the lesson they look forward to.',
   'He asked every student which warm-up they would pick and works through the list. A student who usually hides asked when her turn was.',
   'Telling students in advance whose warm-up it is.',
   'Rankings of any kind on the wall.',
   'He is sharing his list. I am going to ask my classes the same question.'),
  (2, 21, 'e87acd38-2535-59d3-84c2-40c907abdaa2', 'Sofia Thompson', '54d4354e-0f7d-534d-a1be-b10d4d45f6c1', 'Harper Lopez',
   'COMMUNICATION', 'Belonging', '2025-04-29 18:30+00',
   'Sofia wants students to ask questions in front of the class without worrying about looking slow.',
   'She has a question box and answers two anonymous questions at the start of each lesson. Most were questions half the class had.',
   'Saying "good question" only when she means it, and saying why.',
   'Answering a question with "we covered that last week".',
   'She is sending me the question box idea. I am sharing my norms-setting activity.'),
  (2, 22, '54d4354e-0f7d-534d-a1be-b10d4d45f6c1', 'Harper Lopez', '2cbfe0db-d349-53c3-8a2c-79becbe7cea7', 'Wyatt Lewis',
   'COMMUNICATION', 'Belonging', '2025-05-13 20:05+00',
   'Harper wants every student to have spoken once in a whole-class discussion by the end of the week.',
   'She keeps a tally on her seating plan and brings in the students who haven''t spoken yet with a question she knows they can answer.',
   'Letting students write first and then read out what they wrote.',
   'Calling on the same five hands. She noticed it herself on the tally.',
   'She is sending me her tally plan. I am trying it in seminar.'),
  (2, 23, '2562b46a-7ec9-5fdf-8967-254e6a4060b0', 'Ryan Johnson', 'fb351a01-3757-5ff8-8d75-295ca2958f73', 'Julian Hall',
   'PLANNING', 'Curriculum Update', '2025-05-01 19:40+00',
   'Ryan wants the new curriculum''s reading load planned with the students who struggle most in mind.',
   'He goes through each new text and marks where a glossary or a summary would help. He had done the first three texts of my unit before I asked.',
   'Short audio versions of the key texts.',
   'Simplifying a text so far that the argument disappears.',
   'He is sending me his marked-up texts. I am giving him next unit''s sources a month early.'),
  (2, 24, 'fb351a01-3757-5ff8-8d75-295ca2958f73', 'Julian Hall', '24722a6a-e57e-5119-977d-9f2a0ae41444', 'Samuel Davis',
   'CLASSROOM', 'Classroom Routines', '2025-05-15 18:50+00',
   'Julian wants students to settle faster after lunch.',
   'The first task after lunch is always one map or picture with one question. The room calms because there is something to look at.',
   'Dimming the lights for that first task.',
   'Taking the register out loud while the task is running.',
   'He is sending me his image bank. I am trying it in the computer room after lunch.'),
  (2, 25, '155e108a-4bc4-5651-9c08-4ab9dc008ac6', 'Naomi Patel', '61cde6f8-9224-5e92-bdbc-a8194ba3505e', 'Audrey Garcia',
   'COMMUNICATION', 'Belonging', '2025-05-20 20:20+00',
   'Naomi wants students with support plans to join in fully, not watch.',
   'She plans an adapted version of every activity and offers it to everyone, not only the student who needs it. Several students chose it.',
   'Checking in with me before a unit starts.',
   'Deciding on an adaptation on the spot in front of the class.',
   'She is sending me her unit plans a week ahead. I am sending her the students'' current plans.'),
  (2, 26, '47cacdf4-13e3-5148-a47e-3f304a21fcb6', 'Gabriel Baker', '69d26c90-6a5e-5e2b-b105-a5c0dea9661a', 'Ava Patel',
   'CLASSROOM', 'Classroom Routines', '2025-05-22 19:30+00',
   'Gabriel wants students to clean up without being reminded.',
   'Each table has a job card and the jobs rotate weekly. The room was clean in four minutes.',
   'Thanking the table that finishes first.',
   'Doing the last bits himself after the bell.',
   'He is sending me his job cards. I am using the idea for maths equipment.');

-- 1. Preflight, then the rows (or nothing, if they are already in).
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya   constant uuid := 'd3300000-0000-4000-8000-000000000002';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';   -- Morgan Reyes, the seed's sample admin
  ids_c uuid[];  ids_p uuid[];  ids_l uuid[];
  in_public int;  in_snapshot int;  diff int;  got text;  expected_admins text;
  n_cycles int; n_pairings int; n_logs int; n_drafts int; n_pending int; n_invites int; n_real int; n_demo int;
  n_profiles int; n_tagged int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.surveys') is null
     or (select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure) !~ 'surveys_deleted' then
    raise exception '041: reset_demo() is not 038''s, or demo_baseline is incomplete. Apply 035, 027 and 038 first.';
  end if;

  ids_c := array[pg_temp._041_cycle(1), pg_temp._041_cycle(2)];
  select array_agg(pg_temp._041_pairing(cycle_no, nn)), array_agg(pg_temp._041_log(cycle_no, nn))
    into ids_p, ids_l from _041_rows;

  -- The rows, as data: 18 + 26, every person named as their profile says, a teacher of the demo school (never a
  -- lead, task 37), nobody twice in a cycle, Amelia Chen left out.
  select string_agg(format('%s/%s %s', r.cycle_no, r.nn, x.who), ', ' order by r.cycle_no, r.nn) into got
    from _041_rows r
    cross join lateral (values (r.host_id, r.host_name), (r.visitor_id, r.visitor_name)) x(who, name)
    left join public.profiles p on p.id = x.who
   where p.id is null or p.school_id is distinct from demo or p.role is distinct from 'teacher'
      or (p.first_name || ' ' || p.last_name) is distinct from x.name;
  if got is not null then
    raise exception '041: these people are not the named teachers of the demo school: %', got;
  end if;
  if (select count(*) from _041_rows where cycle_no = 1) <> 18 or (select count(*) from _041_rows where cycle_no = 2) <> 26 then
    raise exception '041: expected 18 and 26 rows';
  end if;
  select string_agg(format('%s:%s', cycle_no, who), ', ') into got from (
    select cycle_no, who from (select cycle_no, host_id who from _041_rows
                               union all select cycle_no, visitor_id from _041_rows) a
     group by cycle_no, who having count(*) > 2) x;
  if got is not null then raise exception '041: someone is in more than two pairings of a cycle: %', got; end if;
  if exists (select 1 from _041_rows where host_id = visitor_id)
     or exists (select 1 from _041_rows where '8e59691b-4042-584f-becc-e04ed37574bd' in (host_id, visitor_id))
     or (select count(*) from _041_rows where priya in (host_id, visitor_id)) <> 2 then
    raise exception '041: a self-pairing, Amelia Chen, or not exactly two pairings for Priya Shah';
  end if;
  if not exists (select 1 from public.profiles
                  where id = morgan and school_id = demo and role = 'admin' and email = 'admin@demo.mentorful.co') then
    raise exception '041: Morgan Reyes (%) is not an admin of the demo school', morgan;
  end if;

  select (select count(*) from public.cycles where id = any(ids_c))
       + (select count(*) from public.pairings where id = any(ids_p))
       + (select count(*) from public.conversation_logs where id = any(ids_l)),
         (select count(*) from demo_baseline.cycles where id = any(ids_c))
       + (select count(*) from demo_baseline.pairings where id = any(ids_p))
       + (select count(*) from demo_baseline.conversation_logs where id = any(ids_l))
    into in_public, in_snapshot;

  -- Already applied: every row in both places, identical. Nothing to write.
  if in_public = 90 and in_snapshot = 90 then
    select count(*) into diff from (
      (select to_jsonb(c) from public.cycles c where id = any(ids_c)
       except select to_jsonb(b) from demo_baseline.cycles b where id = any(ids_c))
      union all
      (select to_jsonb(p) from public.pairings p where id = any(ids_p)
       except select to_jsonb(b) from demo_baseline.pairings b where id = any(ids_p))
      union all
      (select to_jsonb(l) from public.conversation_logs l where id = any(ids_l)
       except select to_jsonb(b) from demo_baseline.conversation_logs b where id = any(ids_l))) x;
    if diff > 0 then
      raise exception '041: its rows are in place but % differ from the snapshot. Call reset_demo() first.', diff;
    end if;
    raise notice '041: already applied (2 cycles, 44 pairings, 44 records in public and demo_baseline); nothing written';
    return;
  end if;
  if in_public > 0 or in_snapshot > 0 then
    raise exception '041: % of its 90 rows are in public and % in demo_baseline. Call reset_demo() first.',
      in_public, in_snapshot;
  end if;

  -- The seed state, as 035's preflight defines it.
  select count(*) into n_cycles   from public.cycles            where school_id = demo;
  select count(*) into n_pairings from public.pairings          where school_id = demo;
  select count(*) into n_logs     from public.conversation_logs where school_id = demo;
  select count(*) into n_drafts   from public.conversation_logs where school_id = demo and status <> 'submitted';
  select count(*) into n_pending  from public.pairings          where school_id = demo and status <> 'approved';
  select count(*) into n_invites  from public.invites           where school_id = demo;
  select count(*) into n_real     from public.survey_responses  where school_id = demo and not synthetic;
  select count(*) into n_demo     from public.profiles          where id in (lead, priya);
  select count(*) into n_profiles from public.profiles          where school_id = demo;
  select count(*) into n_tagged   from public.conversation_logs where school_id = demo and strength_tags is not null;
  if (n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo, n_profiles, n_tagged)
     is distinct from (1, 34, 33, 0, 0, 0, 0, 2, 53, 0) then
    raise exception '041: the demo school is not in its seed state (cycles %, pairings %, logs %, drafts %, '
                    'non-approved pairings %, invites %, real survey answers %, demo profiles %, profiles %, '
                    'tagged logs %). Expected 1, 34, 33, 0, 0, 0, 0, 2, 53, 0. Call reset_demo() first.',
      n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo, n_profiles, n_tagged;
  end if;
  if (select count(*) from demo_baseline.cycles) <> 1 or (select count(*) from demo_baseline.pairings) <> 34
     or (select count(*) from demo_baseline.conversation_logs) <> 33 then
    raise exception '041: the snapshot does not hold 1 / 34 / 33. Was a retake made since 038?';
  end if;

  select string_agg(id::text, ',' order by id) into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id) into expected_admins
    from public.profiles where id in (lead, morgan);
  if got is distinct from expected_admins then
    raise exception '041: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
                    'Call reset_demo() first.', got;
  end if;

  select count(*) into diff from (
    (select to_jsonb(c) from public.cycles c where school_id = demo except select to_jsonb(b) from demo_baseline.cycles b)
    union all
    (select to_jsonb(b) from demo_baseline.cycles b except select to_jsonb(c) from public.cycles c where school_id = demo)
    union all
    (select to_jsonb(p) from public.pairings p where school_id = demo except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b except select to_jsonb(p) from public.pairings p where school_id = demo)
    union all
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then
    raise exception '041: cycles, pairings or logs differ from the snapshot (% rows). Call reset_demo() first.', diff;
  end if;

  select count(*) into diff from (
    (select id, role, first_name, last_name, department, email from public.profiles where school_id = demo
     except select id, role, first_name, last_name, department, email from demo_baseline.roster)
    union all
    (select id, role, first_name, last_name, department, email from demo_baseline.roster
     except select id, role, first_name, last_name, department, email from public.profiles where school_id = demo)) x;
  if diff > 0 then
    raise exception '041: the roster differs from demo_baseline.roster (% rows). Call reset_demo() first.', diff;
  end if;

  select count(*) into diff
    from public.profiles p join demo_baseline.profiles b using (id)
   where (p.first_name, p.last_name, p.department, p.years_teaching, p.teaching_style, p.inspiration,
          p.strength_tags, p.personality_tags, p.onboarding_complete, p.updated_at)
         is distinct from
         (b.first_name, b.last_name, b.department, b.years_teaching, b.teaching_style, b.inspiration,
          b.strength_tags, b.personality_tags, b.onboarding_complete, b.updated_at);
  if diff > 0 then
    raise exception '041: the demo accounts'' profiles differ from the snapshot. Call reset_demo() first.';
  end if;

  -- 2. The rows: public first, then the same rows into the snapshot (035 made its columns the live tables').
  insert into public.cycles (id, school_id, name, academic_year, starts_at, ends_at, status, created_at,
                             strategic_priority, neon_id)
  values
    (pg_temp._041_cycle(1), demo, 'Fall 2024', '2024-25', '2024-09-03', '2024-12-20', 'complete',
     '2024-08-26 14:00+00', 'Belonging', null),
    (pg_temp._041_cycle(2), demo, 'Spring 2025', '2024-25', '2025-01-21', '2025-05-30', 'complete',
     '2025-01-13 14:00+00', 'Assessment Literacy', null);

  -- Approved by Morgan Reyes (see the header: an approved_by of the demo lead would break demo:remove), in the
  -- cycle's second week, one every 20 minutes.
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by,
                               approved_at, created_at, domain, strategic_tag, neon_id)
  select pg_temp._041_pairing(r.cycle_no, r.nn), demo, pg_temp._041_cycle(r.cycle_no), r.host_id, r.visitor_id,
         'approved', null, morgan, t.at, t.at, r.domain::public.concern_domain, r.tag, null
    from _041_rows r
    cross join lateral (select case r.cycle_no when 1 then timestamptz '2024-09-09 14:00+00'
                                               else timestamptz '2025-01-27 14:00+00' end
                               + (r.nn - 1) * interval '20 minutes' as at) t;

  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, logged_by, domain, concern,
                                        strength_noted, more_frequently, less_frequently, resources, obstacles,
                                        is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
                                        strategic_tag, status, submitted_at, neon_id, strength_tags)
  select pg_temp._041_log(r.cycle_no, r.nn), demo, pg_temp._041_pairing(r.cycle_no, r.nn),
         pg_temp._041_cycle(r.cycle_no), r.visitor_id, r.domain::public.concern_domain, null,
         r.strength_noted, r.more_frequently, r.less_frequently, r.resources, null,
         true, null, r.submitted_at, r.vision, r.host_id, r.visitor_id,
         r.tag, 'submitted', r.submitted_at, null, null
    from _041_rows r;

  insert into demo_baseline.cycles select * from public.cycles where id = any(ids_c);
  insert into demo_baseline.pairings select * from public.pairings where id = any(ids_p);
  insert into demo_baseline.conversation_logs select * from public.conversation_logs where id = any(ids_l);

  perform set_config('mentorful.wrote_041', 'yes', true);
  raise notice '041: added Fall 2024 (18 pairings, 18 records) and Spring 2025 (26, 26) to public and demo_baseline';
end $$;

-- 3. Assert the end state (whether or not this run wrote anything).
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  got text;  want text;  diff int;  cy record;
begin
  -- The snapshot: 3 / 78 / 77, the new rows by id, and the snapshot's demo cycle still the active one.
  select format('%s / %s / %s', (select count(*) from demo_baseline.cycles), (select count(*) from demo_baseline.pairings),
                (select count(*) from demo_baseline.conversation_logs)) into got;
  if got <> '3 / 78 / 77' then raise exception '041: the snapshot holds % (expected 3 / 78 / 77)', got; end if;

  select string_agg(format('%s %s %s-%s %s %s', name, academic_year, starts_at, ends_at, status,
                           coalesce(strategic_priority, '-')), '; ' order by ends_at) into got
    from demo_baseline.cycles;
  want := 'Fall 2024 2024-25 2024-09-03-2024-12-20 complete Belonging; '
          'Spring 2025 2024-25 2025-01-21-2025-05-30 complete Assessment Literacy; '
          'Fall 2025 2025-26 2025-09-01-2025-12-20 active AI Adoption';
  if got is distinct from want then raise exception '041: snapshot cycles are [%], expected [%]', got, want; end if;

  -- The new rows in public are the snapshot's.
  select count(*) into diff from (
    (select to_jsonb(p) from public.pairings p where id::text like 'd3300000-0041-%'
     except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b where id::text like 'd3300000-0041-%'
     except select to_jsonb(p) from public.pairings p)
    union all
    (select to_jsonb(l) from public.conversation_logs l where id::text like 'd3300000-0041-%'
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b where id::text like 'd3300000-0041-%'
     except select to_jsonb(l) from public.conversation_logs l)) x;
  if diff > 0 then raise exception '041: % new rows differ between public and the snapshot', diff; end if;

  -- When this run wrote the rows, the whole school is exactly the snapshot.
  if current_setting('mentorful.wrote_041', true) = 'yes' then
    select count(*) into diff from (
      (select to_jsonb(c) from public.cycles c where school_id = demo except select to_jsonb(b) from demo_baseline.cycles b)
      union all
      (select to_jsonb(b) from demo_baseline.cycles b except select to_jsonb(c) from public.cycles c where school_id = demo)
      union all
      (select to_jsonb(p) from public.pairings p where school_id = demo except select to_jsonb(b) from demo_baseline.pairings b)
      union all
      (select to_jsonb(b) from demo_baseline.pairings b except select to_jsonb(p) from public.pairings p where school_id = demo)
      union all
      (select to_jsonb(l) from public.conversation_logs l where school_id = demo
       except select to_jsonb(b) from demo_baseline.conversation_logs b)
      union all
      (select to_jsonb(b) from demo_baseline.conversation_logs b
       except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
    if diff > 0 then raise exception '041: the demo school differs from the snapshot (% rows)', diff; end if;
  end if;

  -- Teachers only (task 37), approved by Morgan Reyes, inside their cycle.
  select string_agg(p.id::text, ', ') into got
    from demo_baseline.pairings p
    join demo_baseline.cycles c on c.id = p.cycle_id
   where p.id::text like 'd3300000-0041-%'
     and (p.status <> 'approved' or p.approved_by is distinct from 'debf36dc-b98d-4d38-876b-6238af9eaf24'
          or p.approved_at::date not between c.starts_at and c.ends_at
          or exists (select 1 from public.profiles x where x.id in (p.host_id, p.visitor_id) and x.role <> 'teacher'));
  if got is not null then raise exception '041: pairings not approved by Morgan, outside their cycle or with a lead: %', got; end if;
  select string_agg(l.id::text, ', ') into got
    from demo_baseline.conversation_logs l
    join demo_baseline.cycles c on c.id = l.cycle_id
   where l.id::text like 'd3300000-0041-%'
     and (l.status <> 'submitted' or l.logged_by is distinct from l.visitor_id
          or l.submitted_at::date not between c.starts_at and c.ends_at);
  if got is not null then raise exception '041: records not submitted by their visitor inside the cycle: %', got; end if;

  -- What /admin shows per cycle, counted from the snapshot with C5's rules (029/037) and 028's alignment:
  -- "visits / hosted / visited / debrief / complete; aligned of submitted; domains".
  for cy in
    select * from (values
      ('d3300000-0041-4000-8000-000000000001'::uuid,
       '18 / 18 / 18 / 18 / 8; 7 of 18; CLASSROOM 8, COMMUNICATION 5, PLANNING 5'),
      ('d3300000-0041-4000-8000-000000000002'::uuid,
       '26 / 26 / 26 / 26 / 12; 13 of 26; ASSESSMENT 10, CLASSROOM 6, COMMUNICATION 5, PLANNING 5'),
      ('16ddcc27-4ccf-5879-8ede-2d13f22376a1'::uuid,
       '33 / 32 / 33 / 32 / 14; 10 of 33; ASSESSMENT 7, CLASSROOM 9, COMMUNICATION 8, PLANNING 9')
    ) t(cycle_id, expected)
  loop
    with teachers as (
      select id from public.profiles where school_id = demo and role = 'teacher'
    ), visits as (
      select p.* from demo_baseline.pairings p
       where p.cycle_id = cy.cycle_id and p.status = 'approved'
         and exists (select 1 from demo_baseline.conversation_logs l where l.pairing_id = p.id and l.status = 'submitted')
    ), flags as (
      select t.id,
             exists (select 1 from visits v where v.host_id = t.id) as hosted,
             exists (select 1 from visits v where v.visitor_id = t.id) as visited,
             exists (select 1 from demo_baseline.conversation_logs l
                      where l.cycle_id = cy.cycle_id and l.status = 'submitted' and l.logged_by = t.id) as debrief
        from teachers t
    )
    select format('%s / %s / %s / %s / %s; %s of %s; %s',
             (select count(*) from visits),
             (select count(*) filter (where hosted) from flags),
             (select count(*) filter (where visited) from flags),
             (select count(*) filter (where debrief) from flags),
             (select count(*) filter (where hosted and visited and debrief) from flags),
             (select count(*) from demo_baseline.conversation_logs l join demo_baseline.cycles y on y.id = l.cycle_id
               where l.cycle_id = cy.cycle_id and l.status = 'submitted'
                 and public.normalise_tag(l.strategic_tag) = public.normalise_tag(y.strategic_priority)),
             (select count(*) from demo_baseline.conversation_logs l where l.cycle_id = cy.cycle_id and l.status = 'submitted'),
             (select string_agg(format('%s %s', domain, n), ', ' order by domain::text collate "C")
                from (select domain, count(*) n from demo_baseline.conversation_logs
                       where cycle_id = cy.cycle_id and status = 'submitted' group by domain) d))
      into got;
    if got is distinct from cy.expected then
      raise exception '041: cycle % reads [%], expected [%]', cy.cycle_id, got, cy.expected;
    end if;
  end loop;

  raise notice '041: end state checked (3 cycles, 78 pairings, 77 records in the snapshot; per-cycle totals as listed)';
end $$;

commit;
