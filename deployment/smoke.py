"""Runs only in the ephemeral CI stack. No provider keys needed."""
import os
import httpx

with httpx.Client(base_url="http://127.0.0.1:8000/api/v1/", trust_env=False) as c:
    assert c.get("ready").json()["status"]=="ready"
    assert c.get("/../../docs").status_code==404
    result=c.post("auth/login",json={"identifier":"admin","password":os.environ["DEFAULT_ADMIN_PASSWORD"]})
    result.raise_for_status()
    token=result.json()["access_token"]
    stats=c.get("admin/evaluation",headers={"Authorization":"Bearer "+token})
    assert stats.json()["quota"]=={"limit":0,"used":0}
    assert c.get("admin/evaluation").status_code in (401,403)
    assert c.post("auth/login",json={}).status_code==422
    assert c.post("auth/login",json={}).status_code==429
    # Authenticated reads, ephemeral test DB only. Never print bearer tokens.
    from concurrent.futures import ThreadPoolExecutor
    from time import perf_counter
    def classroom(_):
        start=perf_counter()
        response=c.get("classroom",headers={"Authorization":"Bearer "+token})
        response.raise_for_status()
        assert isinstance(response.json(),dict)
        return (perf_counter()-start)*1000
    with ThreadPoolExecutor(max_workers=6) as pool:
        times=sorted(pool.map(classroom,range(60)))
    print(f"Classroom: 60 authenticated requests, p95 {times[56]:.1f} ms")
    assert times[56]<3000
