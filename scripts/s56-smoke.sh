#!/bin/bash
# S56 手工验收脚本：同一 shell 内启动服务、跑完接口断言后关闭
set -u
PORT=3999
cd "$(dirname "$0")/.." || exit 1
PORT=$PORT node server/index.js > /tmp/evidpath-s56.log 2>&1 &
PID=$!
for i in $(seq 1 40); do
  if curl -s "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then break; fi
  sleep 0.5
done

IDS=$(curl -s "http://127.0.0.1:$PORT/api/jobs" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(JSON.stringify(j.items.slice(0,2).map(i=>i.id)))})")
A=$(echo "$IDS" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d)[0]))")
echo "ids=$IDS"

echo "== 空档案门禁 =="
curl -s -o /tmp/gate.json -w "http=%{http_code} " -X POST "http://127.0.0.1:$PORT/api/match/$A"
cat /tmp/gate.json
echo

echo "== 保存真实档案 =="
curl -s -o /dev/null -w "http=%{http_code}\n" -X PUT "http://127.0.0.1:$PORT/api/candidate" \
  -H 'Content-Type: application/json' \
  -d '{"name":"陈启","education":"本科","cohort":"27届","targetDirections":["数据分析"],"preferredCities":["北京"],"skills":["SQL","Excel","Python"],"experiences":[{"kind":"实习","name":"某公司","role":"数据分析实习生","period":"2026.03-2026.06","description":"负责经营日报","metrics":["覆盖 120 家门店"]}]}'

echo "== plan =="
code=$(curl -s -o /tmp/p.json -w "%{http_code}" -X POST "http://127.0.0.1:$PORT/api/plan/$A")
echo "http=$code"
node -e "const j=require('/tmp/p.json');console.log('degraded',j.degraded,j.degradeReason,'steps',JSON.stringify(j.item?.steps?.map(s=>s.stepKey+':'+s.items.length)))"

echo "== interview =="
code=$(curl -s -o /tmp/i.json -w "%{http_code}" -X POST "http://127.0.0.1:$PORT/api/interview/$A")
echo "http=$code"
node -e "const j=require('/tmp/i.json');console.log('degraded',j.degraded,'groups',JSON.stringify(j.item?.groups?.map(g=>g.groupType+':'+g.questions.length)))"

echo "== compare =="
code=$(curl -s -o /tmp/c.json -w "%{http_code}" -X POST "http://127.0.0.1:$PORT/api/compare" -H 'Content-Type: application/json' -d "{\"jobIds\":$IDS}")
echo "http=$code"
node -e "const j=require('/tmp/c.json');console.log('degraded',j.degraded,j.degradeReason,'rows',j.item?.rows?.length,JSON.stringify(j.item?.rows?.map(r=>r.status)))"

echo "== battle-pack =="
code=$(curl -s -o /tmp/b.json -w "%{http_code}" "http://127.0.0.1:$PORT/api/cluster/$A/battle-pack")
echo "http=$code"
node -e "const j=require('/tmp/b.json');console.log('degraded',j.degraded,'stages',j.item?.stages?.map(s=>s.stageKey+':'+s.status).join(','))"

echo "== dashboard =="
code=$(curl -s -o /tmp/d.json -w "%{http_code}" "http://127.0.0.1:$PORT/api/dashboard/overview")
echo "http=$code"
head -c 240 /tmp/d.json
echo

echo "== resume recommend =="
code=$(curl -s -o /tmp/r.json -w "%{http_code}" -X POST "http://127.0.0.1:$PORT/api/resume/recommend" -H 'Content-Type: application/json' -d '{"resumeText":"陈启 本科 27届 数据分析 SQL Python Excel 负责经营日报 覆盖 120 家门店","education":"本科"}')
echo "http=$code"
node -e "const j=require('/tmp/r.json');console.log('jobCount',j.item?.jobCount,'passed',j.item?.passedCount,'returned',j.item?.items?.length,'first',j.item?.items?.[0]?.job?.id)"

echo "== application create/list =="
code=$(curl -s -o /tmp/a1.json -w "%{http_code}" -X POST "http://127.0.0.1:$PORT/api/applications" -H 'Content-Type: application/json' -d "{\"jobId\":\"$A\"}")
echo "create http=$code"; cat /tmp/a1.json | head -c 260
echo
curl -s "http://127.0.0.1:$PORT/api/applications" | head -c 260
echo

kill $PID 2>/dev/null
wait $PID 2>/dev/null
