import axios from 'axios';

export async function autocompleteBattlePass(headers: any) {
  const urlCurrent = "https://street-prod.carx-online.com/str/v2/client/mobile/events/battle-pass/current?version=4";
  const urlTaskBulkComplete = "https://street-prod.carx-online.com/str/v2/client/mobile/events/battle-pass/tasks/complete";
  const urlRewardsConfig = "https://street-prod.carx-online.com/str/v1/client/remote/rewards/battle-pass-event";
  const urlClaimReward = "https://street-prod.carx-online.com/str/v1/client/remote/rewards/receive_reward";

  console.log("[BattlePass] Fetching current Battle Pass tasks...");
  let tasksCompleted = 0;
  let rewardsClaimed = 0;

  try {
    const resCurrent = await axios.get(urlCurrent, { headers });
    const dataNode = resCurrent.data?.d || {};
    const taskPages = dataNode.taskPages || [];

    const uncompletedTasksPayload: any[] = [];
    for (const page of taskPages) {
      if (Array.isArray(page.tasks)) {
        for (const task of page.tasks) {
          if (task && typeof task === 'object' && !task.isCompleted && task.id) {
            uncompletedTasksPayload.push({
              id: task.id,
              completeCounter: "1"
            });
          }
        }
      }
    }

    if (uncompletedTasksPayload.length > 0) {
      console.log(`[BattlePass] Completing ${uncompletedTasksPayload.length} uncompleted tasks...`);
      for (const taskPayload of uncompletedTasksPayload) {
        try {
          const compRes = await axios.post(urlTaskBulkComplete, [taskPayload], { headers });
          if (compRes.status === 200 && compRes.data?.d === "OK") {
            tasksCompleted++;
          }
        } catch (tErr: any) {
          console.warn(`[BattlePass] Task completion failed for task ${taskPayload.id}:`, tErr.message);
        }
        await new Promise(r => setTimeout(r, 200));
      }
    }

    console.log("[BattlePass] Fetching rewards definition...");
    const rewardsRes = await axios.get(urlRewardsConfig, { headers });
    const rewardsList = rewardsRes.data?.d?.rewards || [];

    if (rewardsList.length > 0) {
      console.log(`[BattlePass] Claiming ${rewardsList.length} potential rewards...`);
      for (const reward of rewardsList) {
        if (!reward || typeof reward !== 'object') continue;

        const rewardId = reward.id;
        const rewardType = reward.type || "";
        const rawValue = reward.value;
        const metaInfo = reward.metaInfo || {};

        let valuePayload = String(rawValue ?? "");
        let metainfoPayload = "";

        const params: Record<string, any> = {};
        if (metaInfo && Array.isArray(metaInfo.parameters)) {
          for (const p of metaInfo.parameters) {
            if (p && typeof p === 'object') {
              params[p.parameterName] = p.parameterValue;
            }
          }
        }

        if (rewardType === "unlock_reward") {
          valuePayload = params.item_id || valuePayload;
          metainfoPayload = params.set_id || "battle_pass_event_rewards";
        } else if (rewardType === "inventory") {
          valuePayload = params.part_id || valuePayload;
        } else if (rewardType === "tyre") {
          valuePayload = String(rawValue ?? "");
          metainfoPayload = params.tyreType || "";
        } else if (rewardType === "car") {
          valuePayload = params.carId || valuePayload;
        }

        const claimPayload = {
          id: rewardId,
          type: rewardType,
          value: valuePayload,
          metaInfo: metainfoPayload
        };

        try {
          const claimRes = await axios.post(urlClaimReward, claimPayload, { headers });
          if (claimRes.status === 200 && claimRes.data?.e === null) {
            rewardsClaimed++;
          }
        } catch (_) {
          // ignore skipped or already claimed rewards
        }
      }
    }

    return {
      status: "success",
      tasksCompleted,
      rewardsClaimed,
      message: `Battle Pass Auto-Completed: ${tasksCompleted} tasks completed, ${rewardsClaimed} rewards claimed.`
    };
  } catch (err: any) {
    console.error("[BattlePass] Error executing Battle Pass tool:", err.message);
    throw new Error(`Battle Pass error: ${err.message}`);
  }
}
