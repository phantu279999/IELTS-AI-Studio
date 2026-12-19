"""Bounded, read-only load test for an explicitly selected instance."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from time import perf_counter
from urllib.request import urlopen
from urllib.parse import urlsplit

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("base")
    parser.add_argument("--requests",type=int,default=60,choices=range(1,501),metavar="1..500")
    parser.add_argument("--workers",type=int,default=4,choices=range(1,17),metavar="1..16")
    parser.add_argument("--p95-ms",type=int,default=1500)
    args=parser.parse_args()
    url=urlsplit(args.base)
    if url.scheme!="https" and not (url.scheme=="http" and url.hostname in ("localhost","127.0.0.1")):
        parser.error("HTTPS or local HTTP required")

    def hit(i):
        start=perf_counter()
        try:
            with urlopen(args.base.rstrip("/")+"/api/v1/ready",timeout=6) as r:
                if r.status!=200 or json.load(r)["status"]!="ready":
                    return None
            return (perf_counter()-start)*1000
        except Exception:
            return None
    with ThreadPoolExecutor(args.workers) as pool:
        values=sorted(x for x in pool.map(hit,range(args.requests)) if x is not None)
    errors=args.requests-len(values)
    p95=values[math.ceil(0.95*len(values))-1] if values else None
    print(json.dumps(dict(total=args.requests, errors=errors, p95_ms=p95)))
    return int(bool(errors) or p95 is None or p95>args.p95_ms)

if __name__=="__main__":
    raise SystemExit(main())
