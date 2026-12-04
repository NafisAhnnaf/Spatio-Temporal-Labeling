"""Comprehensive end-to-end test suite for database-facing API endpoints.
Runs against the live backend at http://localhost:8000.
"""

import asyncio
import time
import httpx
import asyncpg
import os
from dotenv import load_dotenv

load_dotenv()
BASE_URL = "http://localhost:8000"
DB_URL = os.getenv("DATABASE_URL")

async def run_all_tests():
    print(f"=== Starting E2E API Tests against {BASE_URL} ===\n")

    client = httpx.AsyncClient(base_url=BASE_URL, timeout=30.0)

    try:
        # -------------------------------------------------------------
        # 1. Health check
        # -------------------------------------------------------------
        print("1. Testing GET /health...")
        res = await client.get("/health")
        assert res.status_code == 200, f"Health check failed: {res.status_code}"
        assert res.json() == {"ok": True}
        print("   ✓ Health check passed\n")

        # -------------------------------------------------------------
        # 2. Authentication Flow (Signup / Login / Auth Me)
        # -------------------------------------------------------------
        ts = int(time.time())
        test_email = f"test_annotator_{ts}@test.com"
        test_user = f"tester_{ts}"
        test_pass = "SecurePass123!"

        print(f"2. Testing Authentication (Signup with {test_email})...")
        signup_res = await client.post(
            "/auth/signup",
            json={"email": test_email, "username": test_user, "password": test_pass}
        )
        assert signup_res.status_code == 201, f"Signup failed: {signup_res.status_code} {signup_res.text}"
        signup_data = signup_res.json()
        csrf_token = signup_data["csrf_token"]
        assert csrf_token, "No CSRF token returned on signup"
        print(f"   ✓ User registered: ID {signup_data['user']['id']}, CSRF token obtained")

        # Set default headers for subsequent authenticated requests
        auth_headers = {
            "X-CSRF-Token": csrf_token,
        }

        me_res = await client.get("/auth/me", headers=auth_headers)
        assert me_res.status_code == 200, f"Auth me failed: {me_res.status_code}"
        me_data = me_res.json()
        assert me_data["user"]["email"] == test_email
        print(f"   ✓ GET /auth/me verified for user '{me_data['user']['username']}'\n")

        # -------------------------------------------------------------
        # 3. Direct Annotation Sessions API
        # -------------------------------------------------------------
        print("3. Testing Direct Annotation Sessions CRUD...")
        stem_text = "The doctor called at 8 AM. Two hours later, the patient arrived at the clinic."
        create_sess = await client.post("/sessions", json={"username": test_user, "stem_text": stem_text})
        assert create_sess.status_code == 201, f"Create session failed: {create_sess.text}"
        session_id = create_sess.json()["session_id"]
        print(f"   ✓ Created session ID {session_id}")

        get_sess = await client.get(f"/sessions/{session_id}")
        assert get_sess.status_code == 200
        assert get_sess.json()["stem_text"] == stem_text

        # Create two event spans
        span1_res = await client.post(
            f"/sessions/{session_id}/spans",
            json={
                "label_type": "Event",
                "span_text": "called",
                "char_start": 11,
                "char_end": 17,
                "tl_start": 10.0,
                "tl_end": 20.0,
                "source": "manual"
            }
        )
        assert span1_res.status_code == 201
        span1 = span1_res.json()
        assert span1["seq_label"] == "E1"

        span2_res = await client.post(
            f"/sessions/{session_id}/spans",
            json={
                "label_type": "Event",
                "span_text": "arrived",
                "char_start": 54,
                "char_end": 61,
                "tl_start": 40.0,
                "tl_end": 50.0,
                "source": "manual"
            }
        )
        assert span2_res.status_code == 201
        span2 = span2_res.json()
        assert span2["seq_label"] == "E2"
        print(f"   ✓ Added spans E1 (id={span1['id']}) and E2 (id={span2['id']})")

        # Update span position
        update_span = await client.patch(f"/spans/{span1['id']}", json={"tl_start": 12.0, "tl_end": 22.0})
        assert update_span.status_code == 200
        assert update_span.json()["tl_start"] == 12.0

        # Matrix build & save
        matrix_res = await client.get(f"/sessions/{session_id}/matrix")
        assert matrix_res.status_code == 200
        matrix_data = matrix_res.json()
        assert len(matrix_data["matrix"]) == 2
        print(f"   ✓ Computed relation matrix: {matrix_data['matrix']}")

        save_matrix = await client.post(f"/sessions/{session_id}/matrix/save")
        assert save_matrix.status_code == 200
        print("   ✓ Matrix saved to database")

        # Override cell (0, 1) and verify symmetric storage in relations table
        override_res = await client.patch(
            f"/sessions/{session_id}/matrix/override",
            json={"i": 0, "j": 1, "relation_code": 2}  # 2: meets
        )
        assert override_res.status_code == 200
        assert override_res.json()["matrix"][0][1] == 2
        assert override_res.json()["matrix"][1][0] == -2
        print("   ✓ Matrix cell overridden and inverse computed")

        # Verify symmetric rows in relations table directly via DB
        conn = await asyncpg.connect(DB_URL)
        r01 = await conn.fetchval(
            "SELECT relation_code FROM relations WHERE session_id=$1 AND span_i_id=$2 AND span_j_id=$3",
            session_id, span1["id"], span2["id"]
        )
        r10 = await conn.fetchval(
            "SELECT relation_code FROM relations WHERE session_id=$1 AND span_i_id=$2 AND span_j_id=$3",
            session_id, span2["id"], span1["id"]
        )
        assert r01 == 2 and r10 == -2, f"Relations asymmetry detected! r01={r01}, r10={r10}"
        print("   ✓ Verified symmetric relations in database (r01=2, r10=-2)")

        # Mark done & export
        await client.patch(f"/sessions/{session_id}/status", json={"status": "done"})
        exp_sess = await client.get(f"/sessions/{session_id}/export")
        assert exp_sess.status_code == 200
        assert len(exp_sess.json()["spans"]) == 2
        print("   ✓ Session exported successfully\n")

        # -------------------------------------------------------------
        # 4. Stems Pool & Batch Annotation Workflow
        # -------------------------------------------------------------
        print("4. Testing Stems Pool & Batches Workflow...")
        stems_res = await client.get("/stems?page=1&page_size=5")
        assert stems_res.status_code == 200
        stems_data = stems_res.json()
        print(f"   ✓ Stems listed: {stems_data['total']} total stems available")

        # Import a stem for testing
        test_stem_text = f"Early on Monday, Bob submitted the report. By noon, his supervisor approved it. ({ts})"
        import_res = await client.post(
            "/stems/import",
            headers=auth_headers,
            json={"texts": [test_stem_text]}
        )
        assert import_res.status_code == 200
        print("   ✓ Imported new stem")

        imported_stem_id = await conn.fetchval("SELECT id FROM stems WHERE text=$1", test_stem_text)
        assert imported_stem_id, "Imported stem not found in database"

        # Create a batch with this stem
        batch_res = await client.post(
            "/batches",
            headers=auth_headers,
            json={"name": f"Test Batch {ts}", "stem_ids": [imported_stem_id]}
        )
        assert batch_res.status_code == 201, f"Batch creation failed: {batch_res.text}"
        batch_id = batch_res.json()["id"]
        print(f"   ✓ Created batch ID {batch_id}")

        bs_row = await conn.fetchrow("SELECT id FROM batch_stems WHERE batch_id=$1 AND stem_id=$2", batch_id, imported_stem_id)
        batch_stem_id = bs_row["id"]

        # Get batch stem
        bs_res = await client.get(f"/batch-stems/{batch_stem_id}", headers=auth_headers)
        assert bs_res.status_code == 200
        assert bs_res.json()["stem_text"] == test_stem_text

        # Create batch span
        bspan1_res = await client.post(
            f"/batch-stems/{batch_stem_id}/spans",
            headers=auth_headers,
            json={
                "label_type": "Event",
                "span_text": "submitted the report",
                "char_start": 21,
                "char_end": 41,
                "tl_start": 10.0,
                "tl_end": 30.0,
                "source": "manual"
            }
        )
        assert bspan1_res.status_code == 201, f"Create batch span failed: {bspan1_res.text}"
        bspan1 = bspan1_res.json()
        assert bspan1["batch_stem_id"] == batch_stem_id
        # Verify in DB that batch span has proper batch_stem_id and session_id is NULL
        db_span = await conn.fetchrow("SELECT session_id, batch_stem_id FROM spans WHERE id=$1", bspan1["id"])
        assert db_span["session_id"] is None, "session_id must be NULL for batch spans"
        assert db_span["batch_stem_id"] == batch_stem_id, "batch_stem_id must match"
        print(f"   ✓ Created batch span ID {bspan1['id']} with normalized schema (session_id=NULL, batch_stem_id={batch_stem_id})")

        # Save batch matrix
        bsave_res = await client.post(f"/batch-stems/{batch_stem_id}/matrix/save", headers=auth_headers)
        assert bsave_res.status_code == 200
        print("   ✓ Saved batch matrix snapshot and relations")

        # Verify matrix_snapshots table has batch_stem_id and session_id is NULL
        db_snap = await conn.fetchrow("SELECT session_id, batch_stem_id FROM matrix_snapshots WHERE batch_stem_id=$1", batch_stem_id)
        assert db_snap["session_id"] is None
        assert db_snap["batch_stem_id"] == batch_stem_id
        print("   ✓ Verified matrix_snapshots has batch_stem_id and session_id=NULL")

        # Mark batch stem done
        done_res = await client.post(f"/batch-stems/{batch_stem_id}/mark-done", headers=auth_headers)
        assert done_res.status_code == 200
        print("   ✓ Batch stem marked done")

        # Export batch JSON
        b_export = await client.get(f"/batches/{batch_id}/export/json", headers=auth_headers)
        assert b_export.status_code == 200
        b_export_data = b_export.json()
        assert len(b_export_data["stems"]) == 1
        assert b_export_data["stems"][0]["batch_stem_id"] == batch_stem_id
        print("   ✓ Batch exported JSON verified with all stems included\n")

        print("\n=======================================================")
        print("🎉 ALL API TESTS COMPLETED AND PASSED WITH 100% SUCCESS!")
        print("=======================================================\n")

        await conn.close()

    finally:
        await client.aclose()

if __name__ == "__main__":
    asyncio.run(run_all_tests())
