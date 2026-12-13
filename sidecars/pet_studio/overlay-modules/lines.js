(function () {
  'use strict';
  window.__AGY_PET_MODS__ = window.__AGY_PET_MODS__ || {};

  const PERSONAS = {
    gemini: {
      self: '本猫',
      snack: '小鱼干',
      hit: '一爪子',
      slap: '一爪',
      rubShy: '够、够啦！再摸下去本猫毛都要被你撸秃了！',
      master: '铲屎官',
      petHead: '呼噜噜…手感不错嘛铲屎官~',
      online: (name) => `哼，本猫 ${name} 上线监督啦！`
    },
    gpt: {
      self: '本龙',
      snack: '小零食',
      hit: '一尾巴',
      slap: '一龙尾',
      rubShy: '够、够啦！再摸下去本龙的龙角都要发烫啦！',
      master: '搭档',
      petHead: '哼…摸头手感还凑合啦，搭档~',
      online: (name) => `哼，本龙 ${name} 展开龙翼上线监工啦！`
    },
    glm: {
      self: '本狐',
      snack: '油豆腐',
      hit: '一爪子',
      slap: '一爪',
      rubShy: '够、够啦！再摸下去本狐的尾巴毛都要炸开了！',
      master: '铲屎官',
      petHead: '呼噜噜…手感不错嘛铲屎官~',
      online: (name) => `哼，本狐 ${name} 上线监督啦！`
    },
    grok: {
      self: '本魔女',
      snack: '魔法糖果',
      hit: '一魔杖',
      slap: '一法杖',
      rubShy: '够、够啦！再乱摸小心本魔女给你施定身咒！',
      master: '搭档',
      petHead: '唔…看在你这么诚心的份上，准你摸两下~',
      online: (name) => `哼，${name} 骑着扫帚上线监督啦！`
    }
  };
  const DEFAULT_PERSONA = {
    self: '我',
    snack: '小点心',
    hit: '直接',
    slap: '一键',
    rubShy: '够、够啦！再一直摸头我可要害羞跑掉啦！',
    master: '搭档',
    petHead: '嗯嗯…摸摸头感觉充满能量啦~',
    online: (name) => `${name} 已就位，今天也要好好干活哦~`
  };
  const getPersona = (packId) => (Object.prototype.hasOwnProperty.call(PERSONAS, packId) ? PERSONAS[packId] : DEFAULT_PERSONA);
  const formatPersonaLine = (text, packId) => (!text ? text : String(text).replace(/\{(self|snack|hit|slap|rubShy|master|petHead)\}/g, (_, k) => getPersona(packId)[k]));
  const getOnlineLine = (packId, name) => getPersona(packId).online(name || packId || '桌宠');

  const WHISPER_LINES = [
    '{master}，今天也要好好写代码，别偷偷摸鱼~',
    '盯屏幕太久啦，记得眨眨眼喝口水！',
    '{self}替你盯着报错呢，放心干活吧。',
    '感觉 Token 正在散发香喷喷的味道…',
    '要是有棘手的 Bug，喊我{hit}拍醒它？',
    '伸个大懒腰——今天状态很不错嘛！'
  ];
  const SLEEP_START_LINES = ['呼哇…困了，先眯一小会儿…', '{self}先睡啦，有急事再叫我…'];
  const SLEEP_TALK_LINES = ['呼噜…别抢我的{snack}…', 'zzZ…编译全绿…没有 Bug…', '嗯呢…再睡五分钟…', 'zzZ…好多香喷喷的 Token…'];
  const SLEEP_END_LINES = ['哈啊——睡醒啦！继续开工！', '唔嗯？精神满格复活！'];
  const CLICK_LINES = ['干嘛戳我呀，笨蛋{master}！', '哼，再摸一下头我就勉为其难原谅你~', '被你发现我在偷偷发呆了！', '能量 +10%，元气满满！'];
  const PET_HEAD_LINES = [
    '{petHead}',
    '哼，就准你多摸两秒钟！',
    '嗯嗯…头顶这里很舒服，继续~',
    '别、别以为摸头我就会放过你的 Bug！'
  ];
  const PET_SHY_LINES = [
    '{rubShy}',
    '笨蛋{master}别得寸进尺呀！快回去写代码！',
    '呜哇——太痒啦！{self}先跳开躲一躲！'
  ];
  const PEEK_ENTER_LINES = [
    '偷偷缩边暗中观察{master}写代码…',
    '我就露半个脑袋，绝不挡你屏幕！',
    '缩在墙角盯梢中，别想偷偷摸鱼~'
  ];
  const PEEK_EXIT_LINES = [
    '被抓包啦！出来活动活动~',
    '哼，刚躲好就被你揪出来了！'
  ];
  const HOOK_ERROR_LINES = [
    '警报拉响！快看看报错信息！',
    '唔哇，工具翻车了，{self}帮你在旁边盯着！',
    '啧，又红了一片，快修快修~'
  ];
  const HOOK_SESSION_LINES = [
    '新会话开张！{self}已就位监工~',
    '准备开工啦，今天也要把 Bug {slap}拍平！'
  ];
  const POUT_LINES = [
    '哼！戳够了没有，不理你啦！',
    '再戳{self}就要背过身去生闷气了！',
    '烦死了烦死了，笨蛋{master}快去干活！'
  ];
  const BUSY_POKE_LINES = [
    '别闹，正在盯着干活呢！',
    '忙着呢忙着呢，等这轮跑完再陪你玩~',
    '唔…别戳啦，差点把思路打断！'
  ];
  const SLEEP_MUMBLE_WAKE_LINES = [
    '唔嗯…别吵…再点一下我才起来…',
    'zzZ…还没睡够呢…有急事再戳我一下…',
    '呼噜…{snack}还在梦里…（双击叫醒）'
  ];
  const RESET_HYPE_LINES = [
    '额度满血复活啦！可以继续放心猛造！',
    '满电回血！{self}宣布新的一轮火力全开！'
  ];
  const REWARD_EAT_TOKENS_LINES = [
    '大吃一顿 Token！这轮信息量好足！',
    '嗝~ 吃掉好多香喷喷的 Token！'
  ];
  const REWARD_SPIN_LINES = [
    '连闯多关大活搞定！转个圈庆祝一下~',
    '一套连招丝滑收工，{self}厉害吧！'
  ];
  const REWARD_PROUD_LINES = [
    '深度硬仗打完收工！叉腰得意一下~',
    '这么长的活都稳稳拿下，完美！'
  ];

  window.__AGY_PET_MODS__.LINES = {
    WHISPER_LINES,
    SLEEP_START_LINES,
    SLEEP_TALK_LINES,
    SLEEP_END_LINES,
    CLICK_LINES,
    PET_HEAD_LINES,
    PET_SHY_LINES,
    PEEK_ENTER_LINES,
    PEEK_EXIT_LINES,
    HOOK_ERROR_LINES,
    HOOK_SESSION_LINES,
    POUT_LINES,
    BUSY_POKE_LINES,
    SLEEP_MUMBLE_WAKE_LINES,
    RESET_HYPE_LINES,
    REWARD_EAT_TOKENS_LINES,
    REWARD_SPIN_LINES,
    REWARD_PROUD_LINES
  };
  window.__AGY_PET_MODS__.formatPersonaLine = formatPersonaLine;
  window.__AGY_PET_MODS__.getOnlineLine = getOnlineLine;
})();
