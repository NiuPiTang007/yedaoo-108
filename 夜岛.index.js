/* 由 build.mjs 自动生成，勿手改。源：src/islands/index.json */
window.ISLAND_INDEX = [
  {
    "id": "01",
    "n": 1,
    "name": "潮池岛",
    "line": "退潮时露出来的池台，一脚踩错就掉进潮沟。",
    "timeout": 50,
    "rule": "走到灯前点亮它，天黑之前点完九盏。",
    "goal": "潮水退去露出池台，趁天黑前点亮<b>九盏</b>灯。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "sky",
        "label": "天光",
        "unit": "s",
        "min": 0,
        "max": 50
      }
    ],
    "band": {
      "key": "sky",
      "label": "天光"
    },
    "file": "src/islands/01.js"
  },
  {
    "id": "02",
    "n": 2,
    "name": "十五秒的天光",
    "line": "天光只给十五秒，九盏灯全散在断崖上。",
    "timeout": 15,
    "rule": "天光只给十五秒，九盏灯全散在断崖上。",
    "goal": "<b>十五秒</b>，<b>九盏</b>灯，一盏都不能漏。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "sky",
        "label": "天光",
        "unit": "s",
        "min": 0,
        "max": 15
      }
    ],
    "band": {
      "key": "sky",
      "label": "天光"
    },
    "file": "src/islands/02.js"
  },
  {
    "id": "03",
    "n": 3,
    "name": "短了两米的那条坡",
    "line": "近路短两米，可是要爬三级陡坡。",
    "timeout": 16,
    "rule": "近路短两米，可是要爬三级陡坡。",
    "goal": "近路短两米，可是要爬<b>三级陡坡</b>——<b>十六秒</b>里选一条。",
    "readouts": [
      {
        "key": "slope",
        "label": "坡度",
        "unit": "°",
        "min": 0,
        "max": 45
      },
      {
        "key": "dist",
        "label": "路程",
        "unit": "m",
        "min": 0,
        "max": 60
      }
    ],
    "band": {
      "key": "dist",
      "label": "路程"
    },
    "file": "src/islands/03.js"
  },
  {
    "id": "04",
    "n": 4,
    "name": "涨潮前的十七分钟",
    "line": "水会把路一格一格吃掉，脚程掉到四成二。",
    "timeout": 46,
    "rule": "水位每涨一格，脚程掉到四成二。",
    "goal": "在潮水漫过最后一级台阶前，点亮<b>九盏</b>灯。",
    "readouts": [
      {
        "key": "tide",
        "label": "潮位",
        "unit": "m",
        "min": 0,
        "max": 0.95
      },
      {
        "key": "pace",
        "label": "脚程",
        "unit": "×",
        "min": 0.42,
        "max": 1
      }
    ],
    "band": {
      "key": "tide",
      "label": "潮位"
    },
    "file": "src/islands/04.js"
  },
  {
    "id": "05",
    "n": 5,
    "name": "风口上的那一排",
    "line": "风每秒都在推你，想走直线脚下得斜着走。",
    "timeout": 42,
    "rule": "风每秒都在推你，想走直线脚下得斜着走。",
    "goal": "顶着风走完这一排，<b>九盏</b>灯都在风口里。",
    "readouts": [
      {
        "key": "wind",
        "label": "风力",
        "unit": "m/s",
        "min": 0,
        "max": 0.6
      },
      {
        "key": "drift",
        "label": "偏航",
        "unit": "°",
        "min": 0,
        "max": 180
      }
    ],
    "band": {
      "key": "wind",
      "label": "风力"
    },
    "file": "src/islands/05.js"
  },
  {
    "id": "06",
    "n": 6,
    "name": "吃水线",
    "line": "每装一盏灯，栈桥就沉一格；矮台上的那三盏，越晚越够不着。",
    "timeout": 52,
    "rule": "每装一盏，水线就爬高一格；矮台上的灯，越晚越够不着。",
    "goal": "九个灯位从<b>矮</b>到<b>高</b>排开，每装一盏，栈桥沉 <b>11.5 厘米</b>。",
    "readouts": [
      {
        "key": "draft",
        "label": "吃水",
        "unit": "m",
        "min": 0,
        "max": 1.04
      },
      {
        "key": "free",
        "label": "干舷",
        "unit": "cm",
        "min": -48,
        "max": 56
      }
    ],
    "band": {
      "key": "draft",
      "label": "吃水"
    },
    "file": "src/islands/06.js"
  },
  {
    "id": "07",
    "n": 7,
    "name": "多绕一道",
    "line": "省一半的力，就要多收一倍绳。",
    "timeout": 42,
    "rule": "每箱货选一条绳路：绕得越多越省力，也越慢。拉力超过 90 牛就拉不动。",
    "goal": "九箱货，<b>90 牛</b>的力上限，<b>四十二秒</b>——绕几道，你定。",
    "readouts": [
      {
        "key": "pull",
        "label": "拉力",
        "unit": "N",
        "min": 0,
        "max": 120
      },
      {
        "key": "haul",
        "label": "收绳",
        "unit": "s",
        "min": 0,
        "max": 8.7
      },
      {
        "key": "level",
        "label": "绳路",
        "unit": "道",
        "min": 1,
        "max": 4
      }
    ],
    "band": {
      "key": "haul",
      "label": "收绳"
    },
    "file": "src/islands/07.js"
  },
  {
    "id": "08",
    "n": 8,
    "name": "两个滑轮",
    "line": "定滑轮只改方向，动滑轮才省力——合起来，几根绳就是几分之一的力。",
    "timeout": 52,
    "rule": "九箱货分三排：270 / 180 / 90 牛。每箱挑 1 / 2 / 3 股绳——股数越多越省力，也越慢。拉力超过 90 牛就拉不动。",
    "goal": "三股绳托着 <b>270 牛</b>，每股只出 <b>90 牛</b>——<b>五十二秒</b>，九箱货。",
    "readouts": [
      {
        "key": "pull",
        "label": "拉力",
        "unit": "N",
        "min": 0,
        "max": 270
      },
      {
        "key": "haul",
        "label": "收绳",
        "unit": "s",
        "min": 0,
        "max": 5.5
      },
      {
        "key": "level",
        "label": "绳股",
        "unit": "股",
        "min": 1,
        "max": 3
      }
    ],
    "band": {
      "key": "haul",
      "label": "收绳"
    },
    "file": "src/islands/08.js"
  },
  {
    "id": "09",
    "n": 9,
    "name": "光不肯拐弯",
    "line": "镜子转一半，光拐两倍；两面同向转，光会自己走回去。",
    "timeout": 45,
    "rule": "两面铜镜各转 15° 一档：镜面转 θ，反射光偏 2θ。把光接力送进西北死角，点亮三盏熄灯。",
    "goal": "<b>十五度</b>一档，光偏 <b>两倍</b>——<b>四十五秒</b>，把三盏熄灯全点亮。",
    "readouts": [
      {
        "key": "mirror",
        "label": "镜",
        "unit": "°",
        "min": 0,
        "max": 90
      },
      {
        "key": "ray",
        "label": "光",
        "unit": "°",
        "min": 0,
        "max": 180
      }
    ],
    "band": {
      "key": "sky",
      "label": "天光"
    },
    "file": "src/islands/09.js"
  },
  {
    "id": "10",
    "n": 10,
    "name": "热怎么顶起东西",
    "line": "同样一把火，铁胀得少、铝胀得多——材质才是那个决定性的数字。",
    "timeout": 48,
    "rule": "九根杆压在九道石闸下：加煤，杆受热变长，胀到 2.40–3.45 mm 才顶开闸；加过头就顶弯。总共只有十八盆煤。",
    "goal": "九根杆三档料——铁要 <b>三盆</b>、铜要 <b>两盆</b>、铝要 <b>一盆</b>，<b>十八盆</b>正好顶开九道闸。",
    "readouts": [
      {
        "key": "coal",
        "label": "煤",
        "unit": "盆",
        "min": 0,
        "max": 18
      },
      {
        "key": "dl",
        "label": "胀",
        "unit": "mm",
        "min": 0,
        "max": 8
      },
      {
        "key": "carry",
        "label": "手上",
        "unit": "盆",
        "min": 0,
        "max": 3
      }
    ],
    "band": {
      "key": "dl",
      "label": "胀量"
    },
    "file": "src/islands/10.js"
  },
  {
    "id": "11",
    "n": 11,
    "name": "同样一块石头",
    "line": "石头没变，挂在臂的近端和远端，是两个距离。",
    "timeout": 90,
    "rule": "走到投石机旁，按 E 换挂点，让「射程」对上「靶距」，再按 F 发射。",
    "goal": "九台机器各有<b>一块石头</b>，九根靶柱各有一个距离——每台只有<b>一档</b>挂点打得中。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "mass",
        "label": "配重",
        "unit": "档",
        "min": 1,
        "max": 3
      },
      {
        "key": "target",
        "label": "靶距",
        "unit": "m",
        "min": 2,
        "max": 9
      },
      {
        "key": "range",
        "label": "射程",
        "unit": "m",
        "min": 2,
        "max": 9
      }
    ],
    "band": {
      "key": "range",
      "label": "靶距"
    },
    "file": "src/islands/11.js",
    "hideWalk": true,
    "like": "像《Besiege》"
  },
  {
    "id": "12",
    "n": 12,
    "name": "一块一块跳过去",
    "line": "力道只有一格，跳远了和跳近了，都是落水。",
    "timeout": 100,
    "rule": "按住空格蓄力，松手起跳——让「跳距」对上「到下一块」的距离。",
    "goal": "九块潮间石，一块比一块远——<b>力度只差一点</b>，就落进水里。跳过的石头，环会亮。",
    "readouts": [
      {
        "key": "lamp",
        "label": "石",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "hop",
        "label": "跳距",
        "unit": "m",
        "min": 0,
        "max": 5
      },
      {
        "key": "gap",
        "label": "到下一块",
        "unit": "m",
        "min": 0,
        "max": 5
      }
    ],
    "band": {
      "key": "jump",
      "label": "下一块"
    },
    "file": "src/islands/12.js",
    "hideWalk": true,
    "like": "像《超级马里奥》"
  },
  {
    "id": "13",
    "n": 13,
    "name": "涨潮跳石",
    "line": "石头没变，能踩的时间在变少。",
    "timeout": 110,
    "rule": "潮水在涨，前面还有人在抢——按住空格蓄力，赶在他前面跳完九块。",
    "goal": "九块石头一块比一块远，<b>水在涨、人在追</b>——慢一拍就没得踩了。",
    "readouts": [
      {
        "key": "lamp",
        "label": "石",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "hop",
        "label": "跳距",
        "unit": "m",
        "min": 0,
        "max": 5
      },
      {
        "key": "gap",
        "label": "到下一块",
        "unit": "m",
        "min": 0,
        "max": 5
      }
    ],
    "band": {
      "key": "jump",
      "label": "下一块"
    },
    "file": "src/islands/13.js",
    "hideWalk": true,
    "like": "像《超级马里奥》的岛主赛"
  },
  {
    "id": "14",
    "n": 14,
    "name": "抛物线投篮",
    "line": "45 度不是永远最远，筐越高、越要往上仰。",
    "timeout": 90,
    "rule": "力度是死的，只有出手角能动——按 E 调角、按 F 投；九只筐挂在三档高度上。",
    "goal": "同一个出手速度，<b>筐越高、越要仰</b>——45° 在这里不是万能解。",
    "readouts": [
      {
        "key": "lamp",
        "label": "筐",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "angle",
        "label": "出手角",
        "unit": "°",
        "min": 10,
        "max": 54
      },
      {
        "key": "shots",
        "label": "已投",
        "unit": "发",
        "min": 0,
        "max": 30
      }
    ],
    "file": "src/islands/14.js",
    "hideWalk": true,
    "like": "像真实的罚球线：篮子挂高一点，答案就换一个"
  },
  {
    "id": "15",
    "n": 15,
    "name": "两倍角",
    "line": "同一个落点有两条弧，能不能用要看中间挡没挡。",
    "timeout": 90,
    "rule": "力度固定、只有角度能动——可每只筐有两个解；横梁在那儿，低弧撞、高弧过。",
    "goal": "同一个落点，<b>低平一条、高抛一条</b>——横梁在那儿，只有一条走得通。",
    "readouts": [
      {
        "key": "lamp",
        "label": "筐",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "angle",
        "label": "出手角",
        "unit": "°",
        "min": 20,
        "max": 70
      },
      {
        "key": "shots",
        "label": "已投",
        "unit": "发",
        "min": 0,
        "max": 30
      }
    ],
    "file": "src/islands/15.js",
    "hideWalk": true,
    "like": "像真正的投篮：平着送进去，还是砸下来"
  },
  {
    "id": "16",
    "n": 16,
    "name": "换力臂",
    "line": "同样的配重，力臂不是越长越好。",
    "timeout": 90,
    "rule": "配重不变、只有力臂能动——短了力矩小，长了转得慢，中间有个最佳长度。",
    "goal": "同样的配重，<b>力臂不是越长越好</b>——短一半和长一倍，射程居然一样。",
    "readouts": [
      {
        "key": "lamp",
        "label": "筐",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "arm",
        "label": "力臂",
        "unit": "m",
        "min": 0,
        "max": 4
      },
      {
        "key": "shots",
        "label": "已投",
        "unit": "发",
        "min": 0,
        "max": 30
      }
    ],
    "file": "src/islands/16.js",
    "hideWalk": true,
    "like": "像真的投石机：换个挂点，石头就飞不到原来那么远"
  },
  {
    "id": "17",
    "n": 17,
    "name": "湿石",
    "line": "石头湿了会滑，蓄力得反着调。",
    "timeout": 105,
    "rule": "干石落地就站住，湿石还会顺原方向再滑 0.85 m——比石头半径还远。同样的间距，湿的那段要少蓄一点，跳短了让滑行补上。",
    "goal": "石头干湿不一样——<b>湿的那块落上去还会滑</b>，少蓄一点、让滑行补上最后一段。",
    "readouts": [
      {
        "key": "lamp",
        "label": "石",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "ground",
        "label": "这块",
        "unit": "",
        "min": 0,
        "max": 0
      },
      {
        "key": "hop",
        "label": "跳距",
        "unit": "m",
        "min": 0,
        "max": 5
      }
    ],
    "band": {
      "key": "jump",
      "label": "下一块"
    },
    "file": "src/islands/17.js",
    "hideWalk": true,
    "like": "像在潮间带跳石头：干石头踩得住，青苔石头一脚滑出去"
  },
  {
    "id": "18",
    "n": 18,
    "name": "盐水池",
    "line": "浮起来不是箱子变轻，是水变重。",
    "timeout": 100,
    "rule": "池水是淡的，九只球全沉底。按住加盐，水越来越重——密度刚对上的那只浮到刻度环里，停一会儿就亮。",
    "goal": "九只球只是密度不同——<b>水越咸，浮起来的那只越沉</b>。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "rho",
        "label": "水密度",
        "unit": "",
        "min": 1,
        "max": 1.2
      },
      {
        "key": "salt",
        "label": "盐度",
        "unit": "%",
        "min": 0,
        "max": 100
      }
    ],
    "file": "src/islands/18.js",
    "hideWalk": true,
    "like": "像在死海里躺着浮起来——不是人变轻，是水变咸"
  },
  {
    "id": "19",
    "n": 19,
    "name": "沉船货舱",
    "line": "同样重的东西，摊得开就浮得住。",
    "timeout": 100,
    "rule": "九只箱子载重各不相同，箱体只能选九档体积。选小了排水不够沉底，选大了浮得太高、吃水不对。",
    "goal": "载重改不了，<b>能改的只有箱体大小</b>——同样重的货，箱子大一点就浮得住。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "boxv",
        "label": "箱体",
        "unit": "m³",
        "min": 0,
        "max": 1
      },
      {
        "key": "load",
        "label": "载重",
        "unit": "t",
        "min": 0,
        "max": 1
      }
    ],
    "file": "src/islands/19.js",
    "hideWalk": true,
    "like": "像装货上船：货还是那批货，换个大箱子就不沉了"
  },
  {
    "id": "20",
    "n": 20,
    "name": "打捞浮筒",
    "line": "浮力够不够，只看排开的水重不重得过它自己。",
    "timeout": 110,
    "rule": "沉物压在池底。按住打气，浮筒涨、浮力升——浮力过不了沉物的重量，它一动不动。",
    "goal": "沉物多重改不了，<b>能改的只有浮筒的气量</b>——气打够了它才离底。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "air",
        "label": "气量",
        "unit": "%",
        "min": 0,
        "max": 100
      },
      {
        "key": "wt",
        "label": "沉物",
        "unit": "t",
        "min": 0,
        "max": 5
      }
    ],
    "file": "src/islands/20.js",
    "hideWalk": true,
    "like": "像打捞沉船：浮筒不多不少，船才浮得起来"
  },
  {
    "id": "21",
    "n": 21,
    "name": "双筒起吊",
    "line": "一只不够，两只一起抬——浮力是加起来的。",
    "timeout": 115,
    "rule": "沉物比单只浮筒的封顶浮力还重。Q 换浮筒，按住打气，两只都充起来才吊得动。",
    "goal": "两只筒的浮力<b>加起来</b>才算数——一只灌满也吊不动最重的那几只。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "airA",
        "label": "浮筒A",
        "unit": "%",
        "min": 0,
        "max": 100
      },
      {
        "key": "airB",
        "label": "浮筒B",
        "unit": "%",
        "min": 0,
        "max": 100
      }
    ],
    "file": "src/islands/21.js",
    "hideWalk": true,
    "like": "像双吊钩抬沉船：一边松一边紧，船就歪"
  },
  {
    "id": "22",
    "n": 22,
    "name": "深水打捞",
    "line": "浮力只认排开的水有多重，不认水有多深。",
    "timeout": 120,
    "rule": "九只沉物埋在不同深度。按住打气把它提起来，灯在它正上方。",
    "goal": "<b>水深的放得更沉，但要打的气一点没多</b>——只看它自己多重。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "air",
        "label": "气量",
        "unit": "%",
        "min": 0,
        "max": 100
      },
      {
        "key": "wt",
        "label": "沉物",
        "unit": "t",
        "min": 0,
        "max": 5
      },
      {
        "key": "dep",
        "label": "深度",
        "unit": "m",
        "min": 0,
        "max": 4
      }
    ],
    "file": "src/islands/22.js",
    "hideWalk": true,
    "like": "像从深水里捞铁锚：水多深都得给那么多气"
  },
  {
    "id": "23",
    "n": 23,
    "name": "渡口木筏",
    "line": "吃水多深，只看压上去多重、摊得多开。",
    "timeout": 120,
    "rule": "九只筏的吃水线各不相同。靠近一只筏，按 E 换货，把吃水压到它自己的线上。",
    "goal": "<b>每一只筏只配得上其中一只货</b>——这是配对题，不是一条线通到底。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "draft",
        "label": "吃水",
        "unit": "m",
        "min": 0,
        "max": 2
      },
      {
        "key": "line",
        "label": "吃水线",
        "unit": "m",
        "min": 0,
        "max": 2
      },
      {
        "key": "cargo",
        "label": "货",
        "unit": "号",
        "min": 0,
        "max": 9
      }
    ],
    "file": "src/islands/23.js",
    "hideWalk": true,
    "like": "像老渡口配载：货压多了船沉，压少了靠不了岸"
  },
  {
    "id": "24",
    "n": 24,
    "name": "筏上配载",
    "line": "压得平不平，看的是重量乘距离，不是光看重量。",
    "timeout": 120,
    "rule": "左边货位固定放一只货，右边货位更远。按 E 换右货，把倾差压回零。",
    "goal": "<b>右边那只必须比左边轻</b>——远一点，就得轻一点。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "tilt",
        "label": "倾差",
        "unit": "",
        "min": -2,
        "max": 2
      },
      {
        "key": "wtL",
        "label": "左货",
        "unit": "t",
        "min": 0,
        "max": 3.5
      },
      {
        "key": "cargo",
        "label": "右货",
        "unit": "号",
        "min": 0,
        "max": 9
      }
    ],
    "file": "src/islands/24.js",
    "hideWalk": true,
    "like": "像装船配平：一边重了就翻"
  },
  {
    "id": "25",
    "n": 25,
    "name": "涨潮池",
    "line": "潮水不等人，淹到之前得把箱子调够。",
    "timeout": 90,
    "rule": "水位在涨。走到一只箱子旁按 E 换体积，让密度压到 0.95 以下；晚一步它就被水淹了。",
    "goal": "<b>每只箱子都有自己的死线</b>——先淹的那几只，得先处理。",
    "readouts": [
      {
        "key": "lamp",
        "label": "灯",
        "unit": "",
        "min": 0,
        "max": 9
      },
      {
        "key": "boxv",
        "label": "箱体",
        "unit": "m³",
        "min": 0,
        "max": 1
      },
      {
        "key": "load",
        "label": "载重",
        "unit": "t",
        "min": 0,
        "max": 1
      },
      {
        "key": "tide",
        "label": "水位",
        "unit": "m",
        "min": -1,
        "max": 1
      }
    ],
    "file": "src/islands/25.js",
    "hideWalk": true,
    "like": "像赶潮修船：潮一上来，慢一步就沉一条"
  }
];
