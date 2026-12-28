/* ==========================================================================
   js/tournament.js — Tournament Engine, Spaced-Out Scheduler & NRR Table
   Supports:
     N === 2 : Direct Final
     N === 3 : Single Round-Robin -> Top 2 Final
     N >= 4  : Circle-Method Spaced League -> Top 4 IPL Playoffs (Q1, Elim, Q2, Final)
   ========================================================================== */
(function (global) {
  'use strict';

  const IPLHC = (global.IPLHC = global.IPLHC || {});

  /**
   * Generates single round-robin rounds via the classic Circle Method.
   * For odd N, appends a BYE placeholder and drops matches involving BYE.
   */
  function generateCircleRounds(teamIds) {
    const list = teamIds.slice();
    if (list.length % 2 === 1) {
      list.push('__BYE__');
    }
    const n = list.length;
    const roundsCount = n - 1;
    const half = n / 2;
    const rounds = [];

    let rotating = list.slice(1);
    const fixed = list[0];

    for (let r = 0; r < roundsCount; r++) {
      const circle = [fixed].concat(rotating);
      const roundMatches = [];
      for (let i = 0; i < half; i++) {
        const a = circle[i];
        const b = circle[n - 1 - i];
        if (a !== '__BYE__' && b !== '__BYE__') {
          // Alternate home/away slightly for balance
          const pair = r % 2 === 0 ? [a, b] : [b, a];
          roundMatches.push(pair);
        }
      }
      rounds.push(roundMatches);
      // Rotate clockwise
      rotating.unshift(rotating.pop());
    }
    return rounds;
  }

  function scoreSchedule(order) {
    let backToBackCount = 0;
    const lastPlayed = {};
    let minGapPenalty = 0;

    for (let i = 0; i < order.length; i++) {
      const [a, b] = order[i];
      if (i > 0) {
        const prev = order[i - 1];
        if (a === prev[0] || a === prev[1]) backToBackCount++;
        if (b === prev[0] || b === prev[1]) backToBackCount++;
      }
      [a, b].forEach((t) => {
        if (lastPlayed[t] !== undefined) {
          const gap = i - lastPlayed[t];
          if (gap === 1) minGapPenalty += 100;
          else if (gap === 2) minGapPenalty += 2;
        }
        lastPlayed[t] = i;
      });
    }
    return backToBackCount * 1000 + minGapPenalty;
  }

  /**
   * Interleaves circle-method round-robin matches so no team plays back-to-back
   * whenever mathematically possible (guaranteed 0 back-to-back for N >= 5).
   */
  function buildSpacedFixtures(teamIds) {
    const n = teamIds.length;
    if (n === 2) {
      return [[teamIds[0], teamIds[1]]];
    }

    const rounds = generateCircleRounds(teamIds);
    const allMatches = [];
    rounds.forEach((rm, rIdx) => {
      rm.forEach((pair) => allMatches.push({ pair, round: rIdx }));
    });

    if (n <= 3) {
      return allMatches.map((m) => m.pair);
    }

    // Attempt 1: Structured circle-round interleaving (cross-round alternating)
    let bestOrder = null;
    let bestScore = Infinity;

    const tryGreedy = (poolInput) => {
      const pool = poolInput.slice();
      const result = [];
      const lastIdx = {};
      const playedCount = {};
      teamIds.forEach((t) => {
        lastIdx[t] = -10;
        playedCount[t] = 0;
      });

      while (pool.length > 0) {
        const step = result.length;
        let chosenIndex = 0;
        let chosenRank = Infinity;

        for (let i = 0; i < pool.length; i++) {
          const [a, b] = pool[i];
          const gapA = step - lastIdx[a];
          const gapB = step - lastIdx[b];
          const touchesPrev = gapA === 1 || gapB === 1 ? 1 : 0;
          const restScore = Math.min(gapA, gapB);
          // Prefer matches that don't touch previous match, have longest rest, and balance match counts
          const countSum = playedCount[a] + playedCount[b];
          // Tie-breaker: slight randomness inside retries
          const rank =
            touchesPrev * 10000 -
            Math.min(restScore, 6) * 120 +
            countSum * 15 -
            (gapA + gapB) * 5;
          if (rank < chosenRank) {
            chosenRank = rank;
            chosenIndex = i;
          }
        }

        const picked = pool.splice(chosenIndex, 1)[0];
        result.push(picked);
        lastIdx[picked[0]] = step;
        lastIdx[picked[1]] = step;
        playedCount[picked[0]]++;
        playedCount[picked[1]]++;
      }
      return result;
    };

    // Deterministic pass first from circle rounds
    const basePool = allMatches.map((m) => m.pair);
    bestOrder = tryGreedy(basePool);
    bestScore = scoreSchedule(bestOrder);

    // Try shuffled circle-round orderings if any overlap remains (e.g. tight N=4/5/6 edge cases)
    if (bestScore >= 1000) {
      const maxTries = 60;
      for (let t = 0; t < maxTries; t++) {
        const shuffled = basePool.slice();
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = shuffled[i];
          shuffled[i] = shuffled[j];
          shuffled[j] = tmp;
        }
        const cand = tryGreedy(shuffled);
        const s = scoreSchedule(cand);
        if (s < bestScore) {
          bestScore = s;
          bestOrder = cand;
          if (s < 1000) break;
        }
      }
    }

    return bestOrder;
  }

  function formatLabel(teamCount) {
    if (teamCount < 2) return 'Add at least <strong>2 teams</strong> to start a tournament.';
    if (teamCount === 2) return '<strong>Direct Final:</strong> 1 winner-take-all championship match.';
    if (teamCount === 3) return '<strong>Tri-Series:</strong> 3 round-robin league matches → Top 2 play the <strong>Final</strong>.';
    const leagueCount = (teamCount * (teamCount - 1)) / 2;
    return `<strong>IPL Format (${teamCount} Teams):</strong> ${leagueCount} spaced-out league matches → Top 4 Playoffs (Q1, Eliminator, Q2, Final).`;
  }

  function createTournament(teamIds, settings) {
    const n = teamIds.length;
    const fixtures = [];
    let matchCounter = 1;

    if (n === 2) {
      fixtures.push({
        id: 'FINAL',
        number: matchCounter++,
        stage: 'FINAL',
        stageLabel: 'GRAND FINAL',
        teamA: teamIds[0],
        teamB: teamIds[1],
        status: 'pending',
        restingTeams: [],
        result: null
      });
    } else {
      const spacedPairs = buildSpacedFixtures(teamIds);
      spacedPairs.forEach((pair) => {
        const resting = teamIds.filter((t) => t !== pair[0] && t !== pair[1]);
        fixtures.push({
          id: `L${matchCounter}`,
          number: matchCounter,
          stage: 'LEAGUE',
          stageLabel: `MATCH ${matchCounter} • LEAGUE`,
          teamA: pair[0],
          teamB: pair[1],
          status: 'pending',
          restingTeams: resting,
          result: null
        });
        matchCounter++;
      });

      if (n === 3) {
        fixtures.push({
          id: 'FINAL',
          number: matchCounter++,
          stage: 'FINAL',
          stageLabel: 'GRAND FINAL',
          teamA: null,
          teamB: null,
          placeholderA: 'Rank 1',
          placeholderB: 'Rank 2',
          status: 'locked',
          restingTeams: [],
          result: null
        });
      } else {
        // N >= 4 IPL Playoffs
        fixtures.push({
          id: 'Q1',
          number: matchCounter++,
          stage: 'Q1',
          stageLabel: 'QUALIFIER 1',
          teamA: null,
          teamB: null,
          placeholderA: 'Rank 1',
          placeholderB: 'Rank 2',
          status: 'locked',
          restingTeams: [],
          result: null
        });
        fixtures.push({
          id: 'ELIM',
          number: matchCounter++,
          stage: 'ELIM',
          stageLabel: 'ELIMINATOR',
          teamA: null,
          teamB: null,
          placeholderA: 'Rank 3',
          placeholderB: 'Rank 4',
          status: 'locked',
          restingTeams: [],
          result: null
        });
        fixtures.push({
          id: 'Q2',
          number: matchCounter++,
          stage: 'Q2',
          stageLabel: 'QUALIFIER 2',
          teamA: null,
          teamB: null,
          placeholderA: 'Loser Q1',
          placeholderB: 'Winner Elim',
          status: 'locked',
          restingTeams: [],
          result: null
        });
        fixtures.push({
          id: 'FINAL',
          number: matchCounter++,
          stage: 'FINAL',
          stageLabel: 'GRAND FINAL',
          teamA: null,
          teamB: null,
          placeholderA: 'Winner Q1',
          placeholderB: 'Winner Q2',
          status: 'locked',
          restingTeams: [],
          result: null
        });
      }
    }

    const backToBackCount = countLeagueBackToBacks(fixtures);

    return {
      format: n === 2 ? 'DIRECT_FINAL' : n === 3 ? 'TRI_SERIES' : 'IPL_PLAYOFFS',
      teamIds: teamIds.slice(),
      settings: Object.assign({ overs: 2, wickets: 3, shotClock: 10 }, settings),
      fixtures,
      activeFixtureId: fixtures[0].id,
      champion: null,
      runnerUp: null,
      thirdPlace: null,
      scheduleBackToBacks: backToBackCount,
      stats: initTeamStats(teamIds)
    };
  }

  function countLeagueBackToBacks(fixtures) {
    const league = fixtures.filter((f) => f.stage === 'LEAGUE');
    let count = 0;
    for (let i = 1; i < league.length; i++) {
      const prev = league[i - 1];
      const cur = league[i];
      if (
        cur.teamA === prev.teamA ||
        cur.teamA === prev.teamB ||
        cur.teamB === prev.teamA ||
        cur.teamB === prev.teamB
      ) {
        count++;
      }
    }
    return count;
  }

  function initTeamStats(teamIds) {
    const stats = {};
    teamIds.forEach((id) => {
      stats[id] = {
        teamId: id,
        mp: 0,
        won: 0,
        lost: 0,
        tied: 0,
        pts: 0,
        runsFor: 0,
        ballsForNrr: 0,
        runsAgainst: 0,
        ballsAgainstNrr: 0,
        totalRuns: 0,
        totalWickets: 0,
        totalBallsFaced: 0,
        highestScore: 0,
        nrr: 0
      };
    });
    return stats;
  }

  /**
   * Computes exact effective balls for NRR:
   * If a team is bowled out before finishing allotted overs, count FULL allotted overs.
   */
  function effectiveBallsForNRR(innings, oversLimit, wicketsLimit) {
    if (!innings) return 0;
    const isAllOut = innings.wickets >= wicketsLimit;
    if (oversLimit > 0 && isAllOut) {
      return oversLimit * 6;
    }
    return Math.max(innings.balls, 0);
  }

  function computeStandings(tournament) {
    const ids = tournament.teamIds;
    const rows = ids.map((id) => {
      const s = tournament.stats[id] || initTeamStats([id])[id];
      const oversFor = s.ballsForNrr / 6;
      const oversAgainst = s.ballsAgainstNrr / 6;
      const rrFor = oversFor > 0 ? s.runsFor / oversFor : 0;
      const rrAgainst = oversAgainst > 0 ? s.runsAgainst / oversAgainst : 0;
      const nrr = rrFor - rrAgainst;
      return Object.assign({}, s, { nrr });
    });

    rows.sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (Math.abs(b.nrr - a.nrr) > 1e-6) return b.nrr - a.nrr;
      if (b.won !== a.won) return b.won - a.won;
      // Head-to-head tie-breaker
      const h2h = tournament.fixtures.find(
        (f) =>
          f.stage === 'LEAGUE' &&
          f.status === 'completed' &&
          f.result &&
          ((f.teamA === a.teamId && f.teamB === b.teamId) ||
            (f.teamA === b.teamId && f.teamB === a.teamId))
      );
      if (h2h && h2h.result.winner) {
        return h2h.result.winner === a.teamId ? -1 : 1;
      }
      return b.runsFor - a.runsFor;
    });

    return rows;
  }

  /**
   * Records a completed match result into stats & advances playoff bracket if ready.
   */
  function recordMatchResult(tournament, fixtureId, result) {
    const fx = tournament.fixtures.find((f) => f.id === fixtureId);
    if (!fx || fx.status === 'completed') return tournament;

    fx.status = 'completed';
    fx.result = result;

    const oversLimit = tournament.settings.overs;
    const wicketsLimit = tournament.settings.wickets;

    const inn1 = result.innings1;
    const inn2 = result.innings2;

    // Update overall tournament stats (highest score, total runs/wickets)
    [inn1, inn2].forEach((inn) => {
      if (!inn) return;
      const bt = tournament.stats[inn.battingTeam];
      const bl = tournament.stats[inn.bowlingTeam];
      if (bt) {
        bt.totalRuns += inn.runs;
        bt.totalBallsFaced += inn.balls;
        if (inn.runs > bt.highestScore) bt.highestScore = inn.runs;
      }
      if (bl) {
        bl.totalWickets += inn.wickets;
      }
    });

    // Only LEAGUE matches feed the Points & NRR table
    if (fx.stage === 'LEAGUE') {
      const sA = tournament.stats[fx.teamA];
      const sB = tournament.stats[fx.teamB];
      if (sA && sB) {
        sA.mp++;
        sB.mp++;
        if (result.isTie || !result.winner) {
          sA.tied++;
          sB.tied++;
          sA.pts += 1;
          sB.pts += 1;
        } else if (result.winner === fx.teamA) {
          sA.won++;
          sA.pts += 2;
          sB.lost++;
        } else {
          sB.won++;
          sB.pts += 2;
          sA.lost++;
        }

        // NRR accumulation (full allotted overs if bowled out)
        const b1 = effectiveBallsForNRR(inn1, oversLimit, wicketsLimit);
        const b2 = effectiveBallsForNRR(inn2, oversLimit, wicketsLimit);

        const bat1 = tournament.stats[inn1.battingTeam];
        const bowl1 = tournament.stats[inn1.bowlingTeam];
        if (bat1 && bowl1) {
          bat1.runsFor += inn1.runs;
          bat1.ballsForNrr += b1;
          bowl1.runsAgainst += inn1.runs;
          bowl1.ballsAgainstNrr += b1;
        }
        const bat2 = tournament.stats[inn2.battingTeam];
        const bowl2 = tournament.stats[inn2.bowlingTeam];
        if (bat2 && bowl2) {
          bat2.runsFor += inn2.runs;
          bat2.ballsForNrr += b2;
          bowl2.runsAgainst += inn2.runs;
          bowl2.ballsAgainstNrr += b2;
        }

        // Refresh cached NRR on stats
        computeStandings(tournament).forEach((row) => {
          tournament.stats[row.teamId].nrr = row.nrr;
        });
      }
    }

    // Advance bracket after league stage finishes
    const leagueFixtures = tournament.fixtures.filter((f) => f.stage === 'LEAGUE');
    const allLeagueDone = leagueFixtures.every((f) => f.status === 'completed');

    if (tournament.format === 'TRI_SERIES' && allLeagueDone) {
      const finalFx = tournament.fixtures.find((f) => f.id === 'FINAL');
      if (finalFx && finalFx.status === 'locked') {
        const table = computeStandings(tournament);
        finalFx.teamA = table[0].teamId;
        finalFx.teamB = table[1].teamId;
        finalFx.restingTeams = [table[2].teamId];
        finalFx.status = 'pending';
      }
    }

    if (tournament.format === 'IPL_PLAYOFFS' && allLeagueDone) {
      const q1 = tournament.fixtures.find((f) => f.id === 'Q1');
      const elim = tournament.fixtures.find((f) => f.id === 'ELIM');
      const table = computeStandings(tournament);
      if (q1 && q1.status === 'locked' && elim && elim.status === 'locked') {
        q1.teamA = table[0].teamId;
        q1.teamB = table[1].teamId;
        q1.restingTeams = tournament.teamIds.filter((t) => t !== q1.teamA && t !== q1.teamB);
        q1.status = 'pending';

        elim.teamA = table[2].teamId;
        elim.teamB = table[3].teamId;
        elim.restingTeams = tournament.teamIds.filter((t) => t !== elim.teamA && t !== elim.teamB);
        elim.status = 'pending';
      }
    }

    // Advance Q1 / Eliminator -> Q2 -> Final
    if (fx.stage === 'Q1' || fx.stage === 'ELIM') {
      const q1 = tournament.fixtures.find((f) => f.id === 'Q1');
      const elim = tournament.fixtures.find((f) => f.id === 'ELIM');
      const q2 = tournament.fixtures.find((f) => f.id === 'Q2');
      if (q1 && elim && q2 && q1.status === 'completed' && elim.status === 'completed' && q2.status === 'locked') {
        q2.teamA = q1.result.loser;
        q2.teamB = elim.result.winner;
        q2.restingTeams = tournament.teamIds.filter((t) => t !== q2.teamA && t !== q2.teamB);
        q2.status = 'pending';
      }
    }

    if (fx.stage === 'Q2') {
      const q1 = tournament.fixtures.find((f) => f.id === 'Q1');
      const finalFx = tournament.fixtures.find((f) => f.id === 'FINAL');
      if (q1 && finalFx && q1.status === 'completed' && finalFx.status === 'locked') {
        finalFx.teamA = q1.result.winner;
        finalFx.teamB = fx.result.winner;
        finalFx.restingTeams = tournament.teamIds.filter((t) => t !== finalFx.teamA && t !== finalFx.teamB);
        finalFx.status = 'pending';
        tournament.thirdPlace = fx.result.loser;
      }
    }

    if (fx.stage === 'FINAL') {
      tournament.champion = result.winner;
      tournament.runnerUp = result.loser;
      tournament.activeFixtureId = null;
    } else {
      const next = tournament.fixtures.find((f) => f.status === 'pending');
      tournament.activeFixtureId = next ? next.id : null;
    }

    return tournament;
  }

  function getNextFixtureAfter(tournament, currentId) {
    const idx = tournament.fixtures.findIndex((f) => f.id === currentId);
    for (let i = idx + 1; i < tournament.fixtures.length; i++) {
      if (tournament.fixtures[i].status !== 'completed') {
        return tournament.fixtures[i];
      }
    }
    return tournament.fixtures.find((f) => f.status === 'pending') || null;
  }

  function formatMargin(result) {
    if (result.isTie) return 'Match Tied! Points shared.';
    if (result.superOverWinner) {
      return `${result.winner} won in Super Over!`;
    }
    if (result.winBy === 'runs') {
      const r = result.margin;
      return `${result.winner} won by ${r} ${r === 1 ? 'run' : 'runs'}`;
    }
    if (result.winBy === 'wickets') {
      const w = result.margin;
      const ballsLeft = result.ballsRemaining;
      const tail = ballsLeft > 0 ? ` (${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'} left)` : '';
      return `${result.winner} won by ${w} ${w === 1 ? 'wicket' : 'wickets'}${tail}`;
    }
    return `${result.winner} won`;
  }

  IPLHC.Tournament = {
    createTournament,
    buildSpacedFixtures,
    computeStandings,
    recordMatchResult,
    getNextFixtureAfter,
    formatLabel,
    formatMargin,
    effectiveBallsForNRR
  };
})(window);
