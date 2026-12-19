import { useState, useEffect } from "react";
import "./styles.css";
import AuthScreen, { NewPasswordScreen } from "./components/AuthScreen";
import NutritionTab from "./components/NutritionTab";
import SocialTab from "./components/SocialTab";
import CommunityTab from "./components/CommunityTab";
import WorkoutTab from "./components/WorkoutTab";
import ProfileTab from "./components/ProfileTab";
import { UserProfile, FollowList } from "./components/Profiles";
import { MessagesInbox, ChatView } from "./components/Messages";
import { supabase } from "./lib/supabase";
import * as api from "./lib/api";
import { dateKey } from "./utils/helpers";
import { friendlyAuthError } from "./utils/validation";
import { disablePush, refreshNativePush } from "./lib/push";
import { appLink, shareLink, haptic, hideSplash, onAppLink } from "./lib/native";
import { isProfanityError, PROFANITY_MESSAGE } from "./utils/profanity";

const shell={maxWidth:430,margin:"0 auto",height:"100vh",overflow:"auto",background:"var(--bg)",paddingTop:"env(safe-area-inset-top)"};

export default function App(){
  const [session,setSession]=useState(undefined); // undefined = still checking for a saved login
  const [recovering,setRecovering]=useState(false); // opened from a password-reset email
  const [user,setUser]=useState(null);
  const [loadError,setLoadError]=useState("");
  const [reloadKey,setReloadKey]=useState(0);
  const [posts,setPosts]=useState([]);
  const [tab,setTab]=useState("social"); // the app opens on the Feed
  const [toast,setToast]=useState("");
  // Gym invite links look like …/app/#join=CODE. Remember the code through sign-in/sign-up.
  const [joinCode,setJoinCode]=useState(()=>{
    const fromLink=window.location.hash.match(/^#join=([A-Za-z0-9]+)$/)?.[1];
    try{if(fromLink)sessionStorage.setItem("liftd.join",fromLink);return fromLink||sessionStorage.getItem("liftd.join");}
    catch{return fromLink||null;}
  });
  // Also catch invite links opened while the app is already loaded (only the #hash changes, no page reload).
  useEffect(()=>{
    const onHash=()=>{const code=window.location.hash.match(/^#join=([A-Za-z0-9]+)$/)?.[1];if(code)setJoinCode(code);};
    window.addEventListener("hashchange",onHash);
    return ()=>window.removeEventListener("hashchange",onHash);
  },[]);
  // Share links and push notifications open a specific thing: #post=ID, #clip=ID, #user=ID, #dm=USER_ID, #requests, #reports (admins).
  const readLink=()=>{const m=window.location.hash.match(/^#(post|clip|user|dm)=([0-9a-f-]{36})$/i);return m?{type:m[1],id:m[2]}:/^#(requests|reports)$/.test(window.location.hash)?{type:window.location.hash.slice(1)}:null;};
  const [deepLink,setDeepLink]=useState(()=>{
    const l=readLink();
    try{if(l)sessionStorage.setItem("liftd.link",JSON.stringify(l));return l||JSON.parse(sessionStorage.getItem("liftd.link")||"null");}
    catch{return l;}
  });
  useEffect(()=>{
    const onHash=()=>{const l=readLink();if(l)setDeepLink(l);};
    window.addEventListener("hashchange",onHash);
    return ()=>window.removeEventListener("hashchange",onHash);
  },[]);
  function clearDeepLink(){
    setDeepLink(null);
    try{sessionStorage.removeItem("liftd.link");}catch{/* storage unavailable */}
    if(/^#(post|clip|user|dm)=|^#(requests|reports)$/.test(window.location.hash))window.history.replaceState(null,"",window.location.pathname);
  }
  // Unread notifications (🔔 badge), kept live.
  const [unread,setUnread]=useState(0);
  const refreshUnread=()=>api.countUnreadNotifications().then(setUnread).catch(()=>{});
  // Unread direct messages (badge on the ✈ button and the Feed tab).
  const [dmUnread,setDmUnread]=useState(0);
  const refreshDMs=()=>api.countUnreadDMs().then(setDmUnread).catch(()=>{});
  // Screens opened on top of any tab — someone's profile, the Messages inbox, a chat — Instagram-style:
  // Back pops one, tapping a tab closes them all. The tab underneath stays mounted (keeps its scroll/state).
  const [screens,setScreens]=useState([]);
  const pushScreen=s=>setScreens(st=>{const top=st[st.length-1];return top&&top.type===s.type&&top.id===s.id&&top.kind===s.kind?st:[...st,s];});
  const popScreen=()=>setScreens(st=>st.slice(0,-1));

  // iPhone app: a joinliftd.com/app/… link, a liftd:// link or a tapped notification opened the app.
  // Email sign-in links carry the session in the hash; everything else is a normal #post=… style link.
  useEffect(()=>onAppLink(hash=>{
    const p=new URLSearchParams(hash);
    if(p.get("error_description")){flash("That link has expired — request a new one.");return;}
    if(p.get("access_token")&&p.get("refresh_token")){
      supabase.auth.setSession({access_token:p.get("access_token"),refresh_token:p.get("refresh_token")})
        .then(({error})=>{if(error)throw error;if(p.get("type")==="recovery")setRecovering(true);})
        .catch(e=>{console.error(e);flash("That link has expired — request a new one.");});
      return;
    }
    window.location.hash=hash; // the hashchange listeners above take it from here
  }),[]);

  function clearJoinCode(){
    setJoinCode(null);
    try{sessionStorage.removeItem("liftd.join");}catch{/* storage unavailable */}
    if(window.location.hash.startsWith("#join="))window.history.replaceState(null,"",window.location.pathname);
  }

  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,s)=>{
      setSession(s);
      if(event==="PASSWORD_RECOVERY")setRecovering(true);
    });
    return ()=>subscription.unsubscribe();
  },[]);

  // iPhone app: the splash screen stays up until we know whether someone is signed in.
  const ready=session!==undefined&&(!session||!!user||!!loadError);
  useEffect(()=>{if(ready)hideSplash();},[ready]);
  // iPhone app: keep this phone's push token current for the signed-in account.
  useEffect(()=>{if(user?.id)refreshNativePush();},[user?.id]);

  // Load the account whenever a different user signs in (not on routine token refreshes).
  const uid=session?.user?.id;
  useEffect(()=>{
    if(!session){setUser(null);return;}
    let alive=true;
    setLoadError("");
    api.loadUserData(session.user).then(u=>{if(alive)setUser(u);}).catch(e=>{console.error(e);if(alive)setLoadError("Couldn't load your account. Check your connection and try again.");});
    return ()=>{alive=false;};
  },[uid,reloadKey]);

  useEffect(()=>{
    if(user&&tab==="social")api.loadFeed().then(setPosts).catch(e=>{console.error(e);flash("Couldn't load the feed.");});
  },[tab,user?.id]);
  useEffect(()=>{
    if(!user)return;
    refreshUnread();refreshDMs();
    // A new message also creates a (hidden) "dm" notification, so this keeps both badges live.
    return api.subscribeToNotifications(user.id,()=>{refreshUnread();refreshDMs();});
  },[user?.id]);
  // A share/notification link opens the Feed (posts, clips, people) or your Profile (follow requests, admin reports).
  const [profileSheet,setProfileSheet]=useState(null); // "reports" → Profile opens the Reports inbox
  function openReports(){setProfileSheet("reports");goTab("profile");}
  function goTab(id){if(id!==tab)haptic("selection");setScreens([]);setTab(id);}
  function openProfile(id){
    if(!id)return;
    if(id===user?.id){goTab("profile");return;}
    pushScreen({type:"profile",id});
  }
  useEffect(()=>{
    if(!user||!deepLink)return;
    if(deepLink.type==="requests"){goTab("profile");clearDeepLink();}
    else if(deepLink.type==="reports"){if(user.isAdmin)openReports();clearDeepLink();}
    else if(deepLink.type==="dm"){pushScreen({type:"chat",id:deepLink.id});clearDeepLink();}
    else if(deepLink.type==="user"){openProfile(deepLink.id);clearDeepLink();}
    else goTab("social");
  },[user?.id,deepLink]);
  // Likes: shown instantly; overrides[key] is what the user has toggled since the item was loaded.
  const [likeOverrides,setLikeOverrides]=useState({});
  const likeKey=item=>item.kind==="curated"?item.key:`post:${item.id}`;
  // An invite link opens the Community tab, where the gym is joined and opened.
  useEffect(()=>{if(user&&joinCode)goTab("community");},[user?.id,joinCode]);

  function flash(msg){setToast(msg);setTimeout(()=>setToast(t=>t===msg?"":t),3500);}
  // Runs a save; on failure shows a message and returns false so the screen can keep the user's input.
  async function attempt(fn,fail="Couldn't save — check your connection and try again."){
    try{await fn();return true;}
    catch(e){console.error(e);flash(isProfanityError(e)?PROFANITY_MESSAGE:typeof fail==="function"?fail(e):fail);return false;}
  }
  const patch=fn=>setUser(u=>u&&{...u,...fn(u)});

  const actions={
    liked:item=>likeOverrides[likeKey(item)]??!!item.likedByMe,
    likeCount:item=>{const k=likeKey(item),o=likeOverrides[k];return Math.max(0,(item.likeCount||0)+(o===undefined?0:(o?1:0)-(item.likedByMe?1:0)));},
    toggleLike:async item=>{
      const k=likeKey(item), next=!(likeOverrides[k]??!!item.likedByMe);
      if(next)haptic();
      setLikeOverrides(o=>({...o,[k]:next}));
      try{await api.setLike(item,next);}
      catch(e){console.error(e);setLikeOverrides(o=>({...o,[k]:!next}));flash("Couldn't save your like — try again.");}
    },
    // Share a post or clip: the phone's share sheet, or copy the link on a computer. Links always point at joinliftd.com.
    share:async item=>{
      const url=appLink(item.kind==="curated"?`clip=${item.id}`:`post=${item.id}`);
      const who=item.kind==="curated"?"Lift'd Learn":`@${item.author?.username}`;
      const text=item.kind==="curated"?`${item.title} — form tips on Lift'd`:`${who} on Lift'd: ${(item.content||"").slice(0,100)}`;
      try{
        if(await shareLink({title:"Lift'd",text,url}))return;
        await navigator.clipboard.writeText(url);flash("Link copied — paste it anywhere to share.");
      }catch(e){
        if(e?.name==="AbortError")return; // closed the share sheet
        try{await navigator.clipboard.writeText(url);flash("Link copied — paste it anywhere to share.");}
        catch{flash(`Share this link: ${url}`);}
      }
    },
    unread,setUnread,refreshUnread,
    dmUnread,refreshDMs,
    // Anyone's username/avatar → their profile (your own opens the Profile tab).
    openProfile,
    openMessages:()=>pushScreen({type:"inbox"}),
    // Someone's Followers / Following list (kind: "followers" | "following").
    openFollows:(userId,kind)=>pushScreen({type:"follows",id:userId,kind}),
    openChat:userId=>{if(userId!==user.id)pushScreen({type:"chat",id:userId});},
    deepLink,clearDeepLink,openReports,
    logWorkout:entry=>attempt(async()=>{
      const day=dateKey();const saved=await api.insertWorkout(day,entry);
      haptic("success");
      patch(u=>({workouts:{...u.workouts,[day]:[...(u.workouts[day]||[]),saved]}}));
    }),
    addCustomExercise:(group,name)=>attempt(async()=>{
      const saved=await api.addCustomExercise(group,name);
      patch(u=>({customExercises:[...u.customExercises,saved]}));
    },e=>e?.code==="23505"?"You already have an exercise with that name.":"Couldn't add the exercise — check your connection and try again."),
    removeCustomExercise:id=>attempt(async()=>{
      await api.deleteCustomExercise(id);
      patch(u=>({customExercises:u.customExercises.filter(x=>x.id!==id)}));
    },"Couldn't remove the exercise — try again."),
    addFood:food=>attempt(async()=>{
      const day=dateKey();const saved=await api.insertFood(day,food);
      patch(u=>({food:{...u.food,[day]:[...(u.food[day]||[]),saved]}}));
    }),
    removeFood:id=>attempt(async()=>{
      await api.deleteFood(id);
      patch(u=>({food:Object.fromEntries(Object.entries(u.food).map(([d,list])=>[d,list.filter(f=>f.id!==id)]))}));
    }),
    // post: {content, file?, muscle?} — a photo/video file is uploaded first, then the post is saved.
    createPost:({file,...post})=>attempt(async()=>{
      let media=null;
      if(file)media=await api.uploadPostMedia(user.id,file);
      try{
        const saved=await api.insertPost({...post,mediaType:media?.mediaType,mediaPath:media?.path,mediaUrl:media?.url});
        patch(u=>({posts:[saved,...u.posts]}));
        haptic("success");
        setPosts(ps=>[{...saved,author:user},...ps]);
      }catch(e){
        if(media)await api.removePostMedia(media.path).catch(()=>{}); // don't leave an orphaned upload
        throw e;
      }
    },e=>/exceeded|too large|payload/i.test(e?.message||"")?"That file is too big — keep videos under 50 MB.":"Couldn't share your post — check your connection and try again."),
    // Body stats / goal / custom targets: shown instantly, rolled back if the save fails.
    saveNutrition:async next=>{
      const prev=user.nutrition;
      patch(()=>({nutrition:next}));
      const ok=await attempt(()=>api.saveNutrition(user.id,next),"Couldn't save your goals — check your connection and try again.");
      if(!ok)patch(()=>({nutrition:prev}));
      return ok;
    },
    // Follow + save flip instantly in the UI, then roll back if the server rejects it.
    // Follow / unfollow / cancel a request. Private accounts get a request ("requested") until they approve it.
    toggleFollow:async id=>{
      const was=user.following.includes(id)?"following":user.requested.includes(id)?"requested":null;
      const set=state=>patch(u=>({following:state==="following"?[...u.following.filter(f=>f!==id),id]:u.following.filter(f=>f!==id),requested:state==="requested"?[...u.requested.filter(f=>f!==id),id]:u.requested.filter(f=>f!==id)}));
      if(was){set(null);if(!await attempt(()=>api.unfollow(user.id,id)))set(was);return;}
      set("following");haptic();
      try{const status=await api.follow(id);set(status==="pending"?"requested":"following");}
      catch(e){console.error(e);set(null);flash("Couldn't follow — try again.");}
    },
    // Private account: only approved followers see your posts.
    setPrivate:on=>attempt(async()=>{
      const profile=await api.updateProfileRow(user.id,{is_private:on});
      patch(()=>profile);
      flash(on?"Your account is private — only approved followers can see your posts.":"Your account is public.");
    },"Couldn't change your privacy setting — try again."),
    approveFollower:followerId=>attempt(async()=>{await api.approveFollower(user.id,followerId);patch(u=>({followersCount:u.followersCount+1}));},"Couldn't approve — try again."),
    declineFollower:followerId=>attempt(()=>api.removeFollower(user.id,followerId),"Couldn't decline — try again."),
    // Remove someone from your followers (from your Followers list).
    removeFollower:followerId=>attempt(async()=>{await api.removeFollower(user.id,followerId);patch(u=>({followersCount:Math.max(0,u.followersCount-1)}));},"Couldn't remove — try again."),
    toggleSaveClip:async id=>{
      const on=user.savedClips.includes(id);
      const flip=()=>patch(u=>({savedClips:u.savedClips.includes(id)?u.savedClips.filter(c=>c!==id):[...u.savedClips,id]}));
      flip();
      if(!await attempt(()=>on?api.unsaveClip(user.id,id):api.saveClip(id)))flip();
    },
    // avatar: undefined = unchanged, null = remove, data URL string = new photo
    updateProfile:(fields,avatar)=>attempt(async()=>{
      const row={name:fields.name,username:fields.username,bio:fields.bio,location:fields.location,skill:fields.skill};
      if(typeof avatar==="string")row.avatar_url=await api.uploadAvatar(user.id,avatar);
      else if(avatar===null){await api.removeAvatars(user.id);row.avatar_url=null;}
      const profile=await api.updateProfileRow(user.id,row);
      patch(()=>profile);
    },e=>e?.code==="23505"?"That username was just taken — please choose another.":"Couldn't save your profile — check your connection and try again."),
    // Returns an error message, or null on success.
    changePassword:async(current,next)=>{
      const {error:wrong}=await supabase.auth.signInWithPassword({email:user.email,password:current});
      if(wrong){const msg=friendlyAuthError(wrong);return msg==="Incorrect email or password."?"Current password is incorrect.":msg;}
      const {error}=await supabase.auth.updateUser({password:next});
      return error?friendlyAuthError(error):null;
    },
    signOut:async()=>{
      await disablePush().catch(()=>{}); // stop this device getting the old account's alerts
      await supabase.auth.signOut();
      setTab("social");setScreens([]);setPosts([]);
      window.history.replaceState(null,"",window.location.pathname); // drop #signup/#signin so the start screen shows
    },
    flash,
    deletePost:id=>attempt(async()=>{
      const mediaPath=(user.posts.find(p=>p.id===id)||posts.find(p=>p.id===id))?.mediaPath;
      await api.deletePost(id,mediaPath);
      patch(u=>({posts:u.posts.filter(p=>p.id!==id)}));
      setPosts(ps=>ps.filter(p=>p.id!==id));
    },"Couldn't delete the post — try again."),
    report:r=>attempt(()=>api.reportContent(r),"Couldn't send your report — try again."),
    // Blocking also unfollows them and removes their posts from view (the database hides them from then on).
    block:userId=>attempt(async()=>{
      await api.blockUser(userId); // the database also removes follows and friend links both ways
      patch(u=>({following:u.following.filter(f=>f!==userId),requested:u.requested.filter(f=>f!==userId)}));
      setPosts(ps=>ps.filter(p=>p.author.id!==userId));
      flash("Blocked. You won't see each other's posts or messages.");
    },"Couldn't block — try again."),
    unblock:userId=>attempt(()=>api.unblockUser(user.id,userId),"Couldn't unblock — try again."),
    deleteAccount:()=>attempt(async()=>{
      await disablePush().catch(()=>{});
      await api.deleteMyAccount(user.id);
      await supabase.auth.signOut().catch(()=>{}); // the account is already gone; this just clears the local session
      setTab("social");setScreens([]);setPosts([]);setUser(null);
      window.history.replaceState(null,"",window.location.pathname);
    },"Couldn't delete your account — check your connection and try again."),
  };

  if(recovering)return(<div style={shell}><NewPasswordScreen onDone={()=>setRecovering(false)}/></div>);
  if(session===undefined||(session&&!user&&!loadError))return(<div style={shell}><div className="app-loading"><img src="../favicon.svg" alt="" width="64" height="64"/><div>Loading…</div></div></div>);
  if(!session)return(<div style={shell}><AuthScreen/></div>);
  if(loadError)return(<div style={shell}><div className="app-loading"><div style={{color:"var(--text)",fontWeight:700}}>{loadError}</div><div style={{display:"flex",gap:10,marginTop:8}}><button className="btn" onClick={()=>setReloadKey(k=>k+1)}>Try again</button><button className="btn btn-ghost" onClick={actions.signOut}>Sign out</button></div></div></div>);

  const tabs=[
    {id:"nutrition",label:"Nutrition",icon:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Z"/><path d="M12 8v4l3 3"/></svg>},
    {id:"community",label:"Community",icon:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>},
    {id:"social",label:"Feed",icon:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>},
    {id:"workout",label:"Workout",icon:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 4v16M18 4v16M2 9h4M18 9h4M2 15h4M18 15h4M6 9h12M6 15h12"/></svg>},
    {id:"profile",label:"Profile",icon:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>},
  ];

  const screen=screens[screens.length-1];
  return(
    <div className="app">
      <div className="glow-top"/><div className="glow-bottom"/>
      <div className="content" style={screen?{display:"none"}:undefined}>
        {tab==="nutrition"&&<NutritionTab user={user} actions={actions} onOpenProfile={()=>setTab("profile")}/>}
        {tab==="social"&&<SocialTab user={user} posts={posts} actions={actions} onGoToProfile={()=>setTab("profile")}/>}
        {tab==="community"&&<CommunityTab user={user} actions={actions} joinCode={joinCode} onJoinHandled={clearJoinCode}/>}
        {tab==="workout"&&<WorkoutTab user={user} actions={actions}/>}
        {tab==="profile"&&<ProfileTab user={user} actions={actions} startSheet={profileSheet} onStartHandled={()=>setProfileSheet(null)}/>}
      </div>
      {screen&&<div className="content" key={screens.length+":"+screen.type+":"+(screen.id||"")+":"+(screen.kind||"")}>
        {screen.type==="profile"&&<UserProfile userId={screen.id} user={user} actions={actions} onBack={popScreen}/>}
        {screen.type==="follows"&&<FollowList userId={screen.id} kind={screen.kind} user={user} actions={actions} onBack={popScreen}/>}
        {screen.type==="inbox"&&<MessagesInbox user={user} actions={actions} onBack={popScreen}/>}
        {screen.type==="chat"&&<ChatView userId={screen.id} user={user} actions={actions} onBack={()=>{popScreen();refreshDMs();}}/>}
      </div>}
      {toast&&<div className="toast" role="status">{toast}</div>}
      {screen?.type!=="chat"&&<nav className="nav">{tabs.map(t=>{const badge=t.id==="social"?unread+dmUnread:0;return <button key={t.id} className={`nav-btn ${tab===t.id&&!screen?"active":""}`} onClick={()=>goTab(t.id)}><span className="nav-icon-wrap">{t.icon}{badge>0&&<span className="nav-badge" aria-label={`${badge} new notifications and messages`}>{badge>9?"9+":badge}</span>}</span>{t.label}<div className="nav-bar"/></button>;})}</nav>}
    </div>
  );
}
