import React from "react";
import { createClient } from "@/utils/supabase/server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { StitchDashboardView, DashboardViewId } from "@/components/dashboard/StitchDashboardView";
import {
  curriculumModulesCacheStore,
  getCachedCurriculums,
  getCachedCurriculumModules,
  getCachedUserProfile,
  getCachedUserEnrollments,
  getCachedUserProgressList,
  getCachedUserMemories,
  getCachedActiveStudyPlan,
  invalidateUserProfileCache,
  invalidateUserEnrollmentsCache,
  peekScopeCurriculumIds,
  peekUserScope,
  profileCacheStore,
  rememberScopeCurriculumIds,
  rememberUserScope,
} from "@/lib/cache/dataCache";
import { getFastServerUser } from "@/lib/auth/serverAuth";
import { getWaitlistEntitlementForEmail } from "@/lib/waitlistEntitlement";
import { getCurriculumCourseMode, hasUnlimitedCurriculumAccess, isCurriculumExplicitlyUnlocked, isMainCourseLaunched } from "@/lib/programAccess";
import { ensureAndGetUserWallet } from "@/lib/tokens/serverTokenWallet";
import { doesSubjectMatchStream, inferStreamFromSubjects, isSeniorSecondaryClass } from "@/lib/streams";

/** Loads everything the dashboard shell needs with zero sequential waterfalls and SWR caching. */
export async function DashboardRoute({
  params,
  view = "home",
}: {
  params: Promise<{ id: string }>;
  view?: DashboardViewId;
}) {
  const [supabase, resolvedParams] = await Promise.all([createClient(), params]);
  const user = await getFastServerUser(supabase);

  if (!user || user.id !== resolvedParams.id) {
    redirect("/login");
  }

  // Peek warm profile & scope hints so curriculums + syllabus_modules run IN THE SAME FIRST BATCH
  const warmProfile = profileCacheStore.peekStale<any>(`profile_${user.id}`)?.data || null;
  const scopeHint = warmProfile
    ? { classLevel: warmProfile.class_level, board: warmProfile.target_board || warmProfile.board }
    : peekUserScope(user.id);
  const hintCurrIds = scopeHint?.classLevel
    ? peekScopeCurriculumIds(scopeHint.classLevel, scopeHint.board)
    : null;

  const entitlementPromise = getWaitlistEntitlementForEmail(user.email);
  const profilePromise = getCachedUserProfile(supabase, user.id);

  // Courses depend on class + board. With a warm hint they load in Batch 1; on cold first sign-in
  // chain them directly onto profilePromise so they run alongside wallet & entitlement calls.
  const curriculumsPromise: Promise<{ classLevel: string; board: string | null; list: any[] } | null> =
    scopeHint?.classLevel
      ? getCachedCurriculums(supabase, {
          classLevel: scopeHint.classLevel,
          board: scopeHint.board || undefined,
          isPublished: true,
        }).then((list) => ({ classLevel: scopeHint.classLevel, board: scopeHint.board || null, list }))
      : profilePromise
          .then(async (p: any) => {
            if (!p?.class_level) return null;
            const board = p.target_board || p.board || null;
            const list = await getCachedCurriculums(supabase, {
              classLevel: p.class_level,
              board: board || undefined,
              isPublished: true,
            });
            return { classLevel: p.class_level, board, list };
          })
          .catch(() => null);

  // 1. Single parallel batch for ALL user-scoped queries + catalog queries
  const [
    fetchedProfile,
    enrollmentsData,
    progressData,
    memoriesData,
    studyPlan,
    prewarmedCurriculums,
    prewarmedModules,
    waitlistEntitlement,
    tokenWallet,
  ] = await Promise.all([
    profilePromise,
    getCachedUserEnrollments(supabase, user.id),
    getCachedUserProgressList(supabase, user.id, { excludeVisualProgress: true }),
    getCachedUserMemories(supabase, user.id, 10),
    getCachedActiveStudyPlan(supabase, user.id),
    curriculumsPromise,
    hintCurrIds && hintCurrIds.length > 0
      ? getCachedCurriculumModules(supabase, hintCurrIds)
      : Promise.resolve(null),
    entitlementPromise,
    entitlementPromise.then((ent) => ensureAndGetUserWallet(user, ent)),
  ]);

  let profile = fetchedProfile;

  if (!profile) {
    // Self-heal: auto-create the missing profile row in public.profiles
    const { data: newProfile } = await supabase
      .from("profiles")
      .upsert({
        id: user.id,
        email: user.email!,
        full_name: (user.user_metadata?.full_name as string) || null,
        class_level:
          waitlistEntitlement.lockedClassLevel ||
          (user.user_metadata?.class_level as string) ||
          null,
        onboarding_completed: false,
      })
      .select("*")
      .single();

    profile = newProfile;
    invalidateUserProfileCache(user.id);
  } else if (
    waitlistEntitlement.lockedClassLevel &&
    profile.class_level !== waitlistEntitlement.lockedClassLevel
  ) {
    // Keep profile aligned automatically with paid waitlist Crash Course class
    profile = { ...profile, class_level: waitlistEntitlement.lockedClassLevel };
    profileCacheStore.set(`profile_${user.id}`, profile);
    void supabase
      .from("profiles")
      .update({
        class_level: waitlistEntitlement.lockedClassLevel,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);
  }

  // Redirect to onboarding if not yet completed
  if (!profile || !profile.onboarding_completed) {
    redirect("/onboarding");
  }

  profile = {
    ...profile,
    token_balance: tokenWallet.balance,
  };

  // 2. Daily Active Streak Engine: non-blocking fire-and-forget update
  const todayStr = new Date().toISOString().split("T")[0];
  let currentStreak = profile.current_streak || 0;
  let streakUpdated = false;

  if (!profile.last_active_date) {
    currentStreak = Math.max(1, currentStreak);
    streakUpdated = true;
  } else if (profile.last_active_date !== todayStr) {
    const lastActive = new Date(profile.last_active_date);
    const today = new Date(todayStr);
    const diffDays = Math.round((today.getTime() - lastActive.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 1) {
      currentStreak += 1;
      streakUpdated = true;
    } else if (diffDays > 1) {
      currentStreak = 1;
      streakUpdated = true;
    }
  } else if (currentStreak === 0) {
    currentStreak = 1;
    streakUpdated = true;
  }

  if (streakUpdated) {
    profile = {
      ...profile,
      current_streak: currentStreak,
      last_active_date: todayStr,
    };
    profileCacheStore.set(`profile_${user.id}`, profile);
    const userId = user.id;
    after(async () => {
      try {
        await supabase
          .from("profiles")
          .update({
            current_streak: currentStreak,
            last_active_date: todayStr,
            updated_at: new Date().toISOString(),
          })
          .eq("id", userId);
      } catch {}
    });
  }

  // 3. Resolve curriculums (already fetched in Batch 1 if scope hint was warm)
  const resolvedProfileBoard = profile?.target_board || profile?.board || null;
  if (profile?.class_level) {
    rememberUserScope(user.id, profile.class_level, resolvedProfileBoard);
  }
  const allCurriculums =
    prewarmedCurriculums &&
    prewarmedCurriculums.classLevel === profile?.class_level &&
    prewarmedCurriculums.board === resolvedProfileBoard
      ? prewarmedCurriculums.list
      : await getCachedCurriculums(supabase, {
          classLevel: profile?.class_level,
          board: resolvedProfileBoard || undefined,
          isPublished: true,
        });

  const enrollments = enrollmentsData || [];
  const enrolledCurriculums = enrollments
    .map((e) => (Array.isArray(e.curriculums) ? e.curriculums[0] : e.curriculums))
    .filter(Boolean);

  // 4. Fetch slim syllabus modules (reusing Batch 1 modules whenever curriculum set matches!)
  const enrolledCurriculumIds = enrolledCurriculums.map((c: any) => c.id).filter(Boolean);
  const allCurriculumIds = allCurriculums.map((c: any) => c.id).filter(Boolean);
  const targetCurriculumIds = Array.from(new Set([...enrolledCurriculumIds, ...allCurriculumIds]));
  rememberScopeCurriculumIds(profile?.class_level, resolvedProfileBoard, targetCurriculumIds);

  const hintSet = hintCurrIds ? new Set(hintCurrIds) : null;
  const modulesAlreadyPrewarmed =
    Boolean(prewarmedModules) &&
    Boolean(hintSet) &&
    targetCurriculumIds.length > 0 &&
    targetCurriculumIds.every((id) => hintSet!.has(id));

  const allModules = modulesAlreadyPrewarmed
    ? prewarmedModules!
    : targetCurriculumIds.length > 0
    ? await getCachedCurriculumModules(supabase, targetCurriculumIds)
    : await curriculumModulesCacheStore.getOrSet(
        `fallback_mods_${profile?.class_level || "all"}`,
        async () => {
          let fallbackModulesQuery = supabase
            .from("syllabus_modules")
            .select(
              "id, curriculum_id, order_index, title, description, estimated_minutes, key_concepts, success_criteria, class_level, board, subtopics, chapter_notes"
            )
            .order("order_index", { ascending: true });
          if (profile?.class_level) {
            fallbackModulesQuery = fallbackModulesQuery.or(
              `class_level.eq.${profile.class_level},class_level.is.null`
            );
          }
          const { data: modulesData } = await fallbackModulesQuery;
          return modulesData || [];
        }
      );

  const userProgress = progressData || [];
  const userMemories = (memoriesData || []).map((m: any) => ({
    ...m,
    memory_text: m.memory_text || m.content || "",
  }));

  // 5. Dynamic Active Curriculum Resolution
  const progressMap = new Map<string, any>();
  userProgress.forEach((p: any) => progressMap.set(p.syllabus_module_id, p));

  const isModuleDone = (mId: string) => {
    const p = progressMap.get(mId);
    return p?.status === "completed" || !!p?.completed_at;
  };
  const isModuleInProgress = (mId: string) => {
    const p = progressMap.get(mId);
    return p?.status === "in_progress" && !p?.completed_at;
  };

  const studentStream =
    profile?.stream ||
    (isSeniorSecondaryClass(profile?.class_level)
      ? inferStreamFromSubjects(profile?.strong_subjects)
      : null);

  if (studentStream && !profile.stream) {
    profile = { ...profile, stream: studentStream };
  }

  const profileHasCrash =
    typeof profile?.subscription_tier === "string" &&
    /^(crash_course|crash9|crash10|crash11|crash12)$/i.test(profile.subscription_tier.trim());
  const profileUnlimited =
    String(profile?.limit_type || "").toLowerCase() === "unlimited" &&
    typeof profile?.max_requests === "number" &&
    profile.max_requests >= 999999;
  const resolvedEntitlement = {
    hasCrashCourse: waitlistEntitlement.hasCrashCourse || profileHasCrash,
    lockedClassLevel: waitlistEntitlement.lockedClassLevel,
    crashCoursePlan: waitlistEntitlement.crashCoursePlan,
    hasMainPaidPlan: waitlistEntitlement.hasMainPaidPlan,
    mainPlan: waitlistEntitlement.mainPlan,
    unlockAllCrashDays: Boolean(
      waitlistEntitlement.unlockAllCrashDays || waitlistEntitlement.unlimitedAccess || profileUnlimited
    ),
    unlimitedAccess: Boolean(
      waitlistEntitlement.unlimitedAccess || waitlistEntitlement.unlockAllCrashDays || profileUnlimited
    ),
    unlockedCurriculumIds: waitlistEntitlement.unlockedCurriculumIds || [],
    testUnlockAll: false,
  };

  const mainLaunched =
    isMainCourseLaunched() || hasUnlimitedCurriculumAccess(resolvedEntitlement, profile);
  const crashCategoriesSet = new Set(
    allCurriculums
      .filter((c: any) => getCurriculumCourseMode(c) === "crash_course")
      .map((c: any) => String(c?.category || "").toLowerCase())
      .filter(Boolean)
  );
  const playableFilter = (curr: any) => {
    if (isCurriculumExplicitlyUnlocked(resolvedEntitlement, curr?.id)) {
      return true;
    }
    if (!doesSubjectMatchStream(curr?.category, studentStream, profile?.class_level)) {
      return false;
    }
    if (mainLaunched || getCurriculumCourseMode(curr) === "crash_course") {
      return true;
    }
    // If a senior-secondary stream subject (e.g. Class 11 Biology) only has full_syllabus rows in DB so far,
    // allow those chapters cleanly so PCB/Commerce students aren't left with a missing subject.
    const catLower = String(curr?.category || "").toLowerCase();
    return Boolean(studentStream && catLower && !crashCategoriesSet.has(catLower));
  };

  let primaryCurriculum = null;

  for (const curr of enrolledCurriculums.filter(playableFilter)) {
    const cMods = allModules.filter((m: any) => m.curriculum_id === curr.id);
    if (cMods.some((m: any) => isModuleInProgress(m.id))) {
      primaryCurriculum = curr;
      break;
    }
  }

  if (!primaryCurriculum) {
    for (const curr of enrolledCurriculums.filter(playableFilter)) {
      const cMods = allModules.filter((m: any) => m.curriculum_id === curr.id);
      if (cMods.length > 0 && cMods.some((m: any) => !isModuleDone(m.id))) {
        primaryCurriculum = curr;
        break;
      }
    }
  }

  if (!primaryCurriculum) {
    for (const curr of allCurriculums.filter(playableFilter)) {
      const cMods = allModules.filter((m: any) => m.curriculum_id === curr.id);
      if (cMods.length > 0 && cMods.some((m: any) => !isModuleDone(m.id))) {
        primaryCurriculum = curr;
        const enrollUserId = user.id;
        const enrollCurrId = curr.id;
        after(async () => {
          try {
            await supabase
              .from("enrollments")
              .upsert(
                {
                  user_id: enrollUserId,
                  curriculum_id: enrollCurrId,
                  status: "active",
                  enrolled_at: new Date().toISOString(),
                },
                { onConflict: "user_id,curriculum_id" }
              );
            invalidateUserEnrollmentsCache(enrollUserId);
          } catch {}
        });
        if (!enrolledCurriculums.some((c: any) => c.id === curr.id)) {
          enrolledCurriculums.push(curr);
        }
        break;
      }
    }
  }

  if (!primaryCurriculum) {
    primaryCurriculum =
      enrolledCurriculums.find(playableFilter) ||
      allCurriculums.find(playableFilter) ||
      null;
  }

  const visibleCurriculums = allCurriculums.filter(playableFilter);
  const visibleEnrolled = enrolledCurriculums.filter(playableFilter);
  const visibleCurrIds = new Set(visibleCurriculums.map((c: any) => c.id));
  const visibleModules = mainLaunched ? allModules : allModules.filter((m: any) => visibleCurrIds.has(m.curriculum_id));
  const visibleModIds = new Set(visibleModules.map((m: any) => m.id));
  const visibleProgress = mainLaunched ? userProgress : userProgress.filter((p: any) => visibleModIds.has(p.syllabus_module_id));

  return (
    <StitchDashboardView
      user={{ id: user.id, email: user.email }}
      profile={profile}
      primaryCurriculum={primaryCurriculum}
      enrolledCurriculums={visibleEnrolled}
      allCurriculums={visibleCurriculums}
      modules={visibleModules}
      progressRecords={visibleProgress}
      memories={userMemories}
      studyPlan={studyPlan}
      entitlement={resolvedEntitlement}
      view={view}
    />
  );
}
