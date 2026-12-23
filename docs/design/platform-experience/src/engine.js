/* 造型引擎：图标 = 命名部件 + 参数。演示里的 AI 修改、局部重绘、风格对齐都作用于这些参数。 */
const DEF = {}, GROUPS = ['导航', '操作', '内容', '状态', '交易', '数据', '设备'];
const def = (key, name, kw, group, ...parts) => {
  DEF[key] = { key, name, kw, group, parts: parts.map(s => { const [k, label, d] = s.split(':'); return { k, label, d }; }) };
};
/* 部件类型 B 主体 · D 主体上的细节 · S 外部线条 · F 实点 · E 主体上的点 · H 带留白的主体 */
def('search', '搜索', '查询 放大镜 查找 search', '导航', 'B:镜片:C 10.5 10.5 6.5', 'S:手柄:L 15.4,15.4 20.5,20.5');
def('home', '首页', '主页 房子 home', '导航', 'B:屋身:P 3.5,11 12,3.5 20.5,11 20.5,20.5 3.5,20.5', 'D:门:M9.5 20.5V14h5v6.5');
def('menu', '菜单', '列表 导航 menu', '导航', 'S:上线:M4 7h16', 'S:中线:M4 12h16', 'S:下线:M4 17h16');
def('arrow-right', '前进', '箭头 右 下一步 arrow', '导航', 'S:箭杆:M4 12h15.5', 'S:箭头:L 13.5,5.5 20,12 13.5,18.5');
def('chevron-right', '展开', '更多 右 chevron', '导航', 'S:折线:L 9,5 16,12 9,19');
def('map-pin', '位置', '定位 地址 地图 pin', '导航', 'B:外形:M12 21.5S19 15.2 19 10a7 7 0 0 0-14 0c0 5.2 7 11.5 7 11.5z', 'D:圆心:C 12 10 2.5');
def('globe', '全球', '网络 语言 地球 globe', '导航', 'B:球体:C 12 12 8.5', 'D:赤道:M3.5 12h17', 'D:经线:M12 3.5c-5 5-5 12 0 17c5-5 5-12 0-17');
def('scan', '扫码', '扫描 二维码 scan', '导航', 'S:左上角:L 4,8.5 4,4 8.5,4', 'S:右上角:L 15.5,4 20,4 20,8.5', 'S:右下角:L 20,15.5 20,20 15.5,20', 'S:左下角:L 8.5,20 4,20 4,15.5', 'S:扫描线:M4 12h16');
def('plus', '添加', '新增 加号 plus', '操作', 'S:十字:M12 4.5v15M4.5 12h15');
def('check', '完成', '对勾 确认 勾选 check', '操作', 'S:对勾:L 4.5,12.5 9.5,17.5 19.5,6.5');
def('close', '关闭', '叉 取消 close', '操作', 'S:叉形:M6 6l12 12M18 6L6 18');
def('edit', '编辑', '铅笔 修改 笔 edit', '操作', 'B:笔身:P 4,20 4,16 15.5,4.5 19.5,8.5 8,20', 'D:笔箍:M12.8 7.2l4 4');
def('trash', '删除', '垃圾桶 移除 trash', '操作', 'S:桶盖:M4 6.5h16', 'S:提手:L 9,6.3 9,3.5 15,3.5 15,6.3', 'B:桶身:P 6,6.5 18,6.5 17,20.5 7,20.5', 'D:竖纹:M10 10.5v6M14 10.5v6');
def('copy', '复制', '拷贝 副本 copy', '操作', 'B:前页:R 8.5 8.5 12 12', 'S:后页:L 5.5,15.5 3.5,15.5 3.5,3.5 15.5,3.5 15.5,5.5');
def('download', '下载', '保存 导出 download', '操作', 'S:箭杆:M12 4v11', 'S:箭头:L 7.5,11 12,15.5 16.5,11', 'S:托盘:M4.5 20h15');
def('upload', '上传', '导入 upload', '操作', 'S:箭杆:M12 15.5v-11', 'S:箭头:L 7.5,8.5 12,4 16.5,8.5', 'S:托盘:M4.5 20h15');
def('share', '分享', '转发 share', '操作', 'S:连线:M8.3 10.9l7-3.7M8.3 13.1l7 3.7', 'B:起点:C 6 12 2.6', 'B:上节点:C 17.6 6 2.6', 'B:下节点:C 17.6 18 2.6');
def('link', '链接', '网址 连接 link', '操作', 'S:上环:M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7L11.8 6.5', 'S:下环:M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.4-1.4');
def('refresh', '刷新', '重试 同步 循环 refresh', '操作', 'S:环线:M19.3 13a7.5 7.5 0 1 1-1.9-6.2L19.5 9', 'S:箭头:L 19.5,4 19.5,9 14.5,9');
def('filter', '筛选', '过滤 漏斗 filter', '操作', 'B:漏斗:P 3.5,4.5 20.5,4.5 14,12.5 14,19.5 10,17.5 10,12.5');
def('sliders', '调节', '参数 设置 sliders', '操作', 'S:上轨:M4 7.5h16', 'S:下轨:M4 16.5h16', 'H:上钮:C 9 7.5 2.4', 'H:下钮:C 15 16.5 2.4');
def('gear', '设置', '齿轮 配置 gear', '操作', 'B:齿轮:G 12 12 9 6.9 8', 'D:轴心:C 12 12 2.7');
def('send', '发送', '纸飞机 提交 send', '操作', 'B:机身:P 3,10.5 21,3.5 14.5,20.5 11,13', 'D:折痕:M11 13l4.5-4.5');
def('eye', '查看', '眼睛 可见 预览 eye', '操作', 'B:眼眶:M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'D:瞳孔:C 12 12 2.8');
def('calendar', '日历', '日程 日期 预约 签到 calendar', '内容', 'B:页面:R 4 5.5 16 15', 'D:页眉:M4 10.5h16', 'S:挂环:M8 3v4.5M16 3v4.5', 'E:日期点:C 8.3 14.7 1.1', 'E:日期点:C 12 14.7 1.1', 'E:日期点:C 15.7 14.7 1.1');
def('mail', '邮件', '信封 消息 mail', '内容', 'B:信封:R 3.5 5.5 17 13', 'D:封口:L 3.9,7 12,13 20.1,7');
def('chat', '消息', '聊天 对话 评论 客服 chat', '内容', 'B:气泡:P 4,5 20,5 20,16 11.5,16 7,20 7,16 4,16', 'D:文字行:M8 9h8M8 12.3h5');
def('camera', '相机', '拍照 照片 camera', '内容', 'B:机身:P 3.5,8 7.5,8 9.2,5 14.8,5 16.5,8 20.5,8 20.5,19 3.5,19', 'D:镜头:C 12 13.2 3.4');
def('image', '图片', '相册 照片 image', '内容', 'B:画框:R 3.5 4.5 17 15', 'D:山形:L 3.5,16.5 9,11 13.5,15.5 16,13 20.5,17', 'E:太阳:C 15.5 8.8 1.4');
def('folder', '文件夹', '目录 收纳 folder', '内容', 'B:夹身:P 3.5,5.5 9.5,5.5 11.8,8 20.5,8 20.5,19 3.5,19', 'D:夹口:M3.5 11.5h17');
def('file', '文件', '文档 合同 file', '内容', 'B:纸张:P 5.5,3 14,3 18.5,7.5 18.5,21 5.5,21', 'D:折角:L 13.5,3.3 13.5,8 18.2,8', 'D:文字行:M9 12.5h6M9 16h6');
def('book', '手册', '书 指南 课程 book', '内容', 'B:书封:R 5 3.5 14 17', 'D:书脊:M9 3.5v17');
def('video', '视频', '录像 直播 video', '内容', 'B:机身:R 2.5 6 13 12', 'B:镜头:P 17.5,10.8 21.5,8 21.5,16 17.5,13.2');
def('play', '播放', '开始 play', '内容', 'B:三角:P 7,4 19.5,12 7,20');
def('pause', '暂停', '停止 pause', '内容', 'B:左柱:R 6 4.5 4 15', 'B:右柱:R 14 4.5 4 15');
def('mic', '语音', '麦克风 录音 mic', '内容', 'B:话筒:R 9 2.5 6 11.5 3', 'S:支架:M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5');
def('volume', '音量', '声音 喇叭 volume', '内容', 'B:喇叭:P 3.5,9 7.5,9 12.5,4.5 12.5,19.5 7.5,15 3.5,15', 'S:声波:M16 9a4.5 4.5 0 0 1 0 6M18.6 6.4a8 8 0 0 1 0 11.2');
def('user', '用户', '成员 账号 我的 user', '状态', 'B:头部:C 12 8 4', 'B:肩部:M4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5z');
def('users', '团队', '成员 多人 users', '状态', 'B:头部:C 9 8.5 3.5', 'B:肩部:M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5z', 'S:同伴:M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 14.9c2 .8 3.5 2.5 3.5 5.1');
def('bell', '通知', '铃铛 提醒 bell', '状态', 'B:铃身:M12 4a6 6 0 0 0-6 6v5l-2 3h16l-2-3v-5a6 6 0 0 0-6-6z', 'S:铃舌:M10 20.7a2.2 2.2 0 0 0 4 0');
def('heart', '收藏', '喜欢 爱心 心 heart', '状态', 'B:心形:M12 20S3.5 15 3.5 9.2A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.6C20.5 15 12 20 12 20z');
def('star', '星标', '评分 星星 star', '状态', 'B:星形:T 12 12.6 9.4 4.2');
def('clock', '时间', '时钟 历史 clock', '状态', 'B:表盘:C 12 12 8.5', 'D:指针:L 12,7 12,12 15.5,14');
def('info', '信息', '说明 提示 info', '状态', 'B:圆底:C 12 12 8.5', 'D:竖线:M12 11v5.5', 'E:圆点:C 12 7.8 1.1');
def('warning', '警告', '异常 注意 warning', '状态', 'B:三角:P 12,3.5 21.5,20 2.5,20', 'D:竖线:M12 9.5v5', 'E:圆点:C 12 17.2 1.1');
def('help', '帮助', '问号 疑问 help', '状态', 'B:圆底:C 12 12 8.5', 'D:问号:M9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.9.6-1.3 1-1.3 2', 'E:圆点:C 12 16.7 1.1');
def('lock', '锁定', '密码 安全 锁 lock', '状态', 'S:锁梁:M8 10.3V7.5a4 4 0 0 1 8 0v2.8', 'B:锁身:R 5 10.5 14 10', 'D:锁孔:M12 14.2v2.8');
def('shield', '安全', '盾牌 保障 认证 shield', '状态', 'B:盾形:M12 3l7.5 3v5.5c0 4.7-3.1 7.9-7.5 9.5-4.4-1.6-7.5-4.8-7.5-9.5V6z', 'D:对勾:L 8.5,12 11,14.5 15.5,9.5');
def('sun', '日间', '太阳 亮色 天气 sun', '状态', 'B:日轮:C 12 12 4', 'S:光芒:M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7');
def('moon', '夜间', '月亮 暗色 睡眠 moon', '状态', 'B:月形:M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z');
def('cart', '购物车', '购买 加购 cart', '交易', 'S:把手:L 2.5,4 5.4,4 6.2,7', 'B:车篮:P 6.2,7 20.8,7 18.6,15.5 8.2,15.5', 'F:左轮:C 9.7 19.4 1.5', 'F:右轮:C 17 19.4 1.5');
def('gift', '礼物', '赠品 礼盒 权益 gift', '交易', 'S:蝴蝶结:M12 7C9 7 7 6 7 4.5S8.8 2.5 10 3.5 12 7 12 7s.8-2.5 2-3.5 3-.5 3 1S15 7 12 7', 'B:盒身:R 4.5 11 15 9.5', 'B:盒盖:R 3 7 18 4', 'D:丝带:M12 7v13.5');
def('ticket', '优惠券', '卡券 票 折扣 coupon ticket', '交易', 'B:券面:M3.5 6h17v4a2 2 0 0 0 0 4v4h-17v-4a2 2 0 0 0 0-4z', 'D:撕线:M14.5 6.5v2M14.5 11v2M14.5 15.5v2');
def('tag', '标签', '价格 分类 tag', '交易', 'B:签身:P 3.5,3.5 12,3.5 20.5,12 12,20.5 3.5,12', 'E:穿孔:C 8 8 1.5');
def('wallet', '钱包', '余额 支付 资产 wallet', '交易', 'S:翻盖:L 5,6 15.5,3 16.5,6', 'B:包身:R 3.5 6 17 13.5', 'D:搭扣:M20.5 10.5h-5a2.2 2.2 0 0 0 0 4.5h5');
def('card', '银行卡', '会员卡 支付 信用卡 card', '交易', 'B:卡面:R 3 5.5 18 13', 'D:磁条:M3 10h18', 'D:卡号:M6.5 14.8h4');
def('store', '门店', '店铺 商家 store', '交易', 'B:店身:R 4.5 9.5 15 11', 'H:雨棚:P 4.8,3.5 19.2,3.5 21.5,9.5 2.5,9.5', 'D:店门:L 9.5,20.5 9.5,14.5 14.5,14.5 14.5,20.5');
def('crown', '会员', '皇冠 VIP 等级 crown', '交易', 'B:冠身:P 3.5,7 8,11 12,4.5 16,11 20.5,7 18.8,19 5.2,19', 'D:冠带:M5.6 15.6h12.8');
def('trophy', '奖杯', '成就 排行 trophy', '交易', 'S:把手:M7 5.5H3.8c0 3 1.2 5 3.6 5.2M17 5.5h3.2c0 3-1.2 5-3.6 5.2', 'B:杯身:M7 3.5h10v6.5a5 5 0 0 1-10 0z', 'S:底座:M12 15v5M8 20.5h8');
def('medal', '勋章', '徽章 荣誉 medal', '交易', 'S:绶带:L 8.5,14 7,21.5 12,18.8 17,21.5 15.5,14', 'B:章面:C 12 9 6', 'D:对勾:L 9.5,9.2 11.4,11 14.6,7.4');
def('fire', '热门', '火焰 热度 活动 fire', '交易', 'B:火焰:M12 2.5c.8 3.6 6 5.8 6 11.2A6 6.3 0 0 1 12 21.5a6 6.3 0 0 1-6-6.8c0-2.4 1.3-3.9 2.5-5 .2 1.8.9 2.6 1.8 3 .2-3.7.3-7 1.7-10.2z');
def('chart', '统计', '图表 柱状图 报表 chart', '数据', 'S:基线:M4 20.5h16', 'B:低柱:R 5 12.5 3 5', 'B:中柱:R 10.5 8 3 9.5', 'B:高柱:R 16 4 3 13.5');
def('trend', '趋势', '增长 上升 trend', '数据', 'S:折线:L 3.5,17 9,11.5 13,15 20.5,6.5', 'S:箭头:L 15,6.5 20.5,6.5 20.5,12');
def('pie', '占比', '饼图 比例 pie', '数据', 'B:圆盘:C 12 12 8.5', 'D:分割:L 12,3.5 12,12 19,16.4');
def('database', '数据库', '存储 数据 database', '数据', 'B:桶身:M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6c0-1.7-3.1-3-7-3s-7 1.3-7 3z', 'D:顶沿:M5 6c0 1.7 3.1 3 7 3s7-1.3 7-3', 'D:中沿:M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3');
def('server', '服务器', '主机 机房 server', '数据', 'B:上机架:R 4 4 16 7', 'B:下机架:R 4 13 16 7', 'E:指示灯:C 7.7 7.5 1.1', 'E:指示灯:C 7.7 16.5 1.1');
def('cloud', '云端', '云 同步 cloud', '数据', 'B:云形:M7 19a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.3A3.9 3.9 0 0 1 17.5 19z');
def('code', '代码', '开发 源码 code', '数据', 'S:左括号:L 8,7 3,12 8,17', 'S:右括号:L 16,7 21,12 16,17', 'S:斜线:M13.5 5l-3 14');
def('terminal', '终端', '命令行 控制台 terminal', '数据', 'B:窗口:R 3 4.5 18 15', 'D:提示符:L 7,9 10,12 7,15', 'D:光标:M12.5 15.2h4.5');
def('key', '密钥', '钥匙 令牌 权限 key', '数据', 'B:钥匙环:C 8 15.5 4.5', 'S:钥匙杆:L 11.3,12.2 20,3.5', 'S:齿:L 16,7.5 18.8,10.3');
def('bolt', '快捷', '闪电 极速 充电 bolt', '数据', 'B:闪电:P 13.5,2.5 5,13.5 11,13.5 10,21.5 19,10 13,10');
def('phone', '手机', '移动端 设备 phone', '设备', 'B:机身:R 6.5 2.5 11 19', 'D:指示条:M10.5 18h3');
def('monitor', '显示器', '桌面 电脑 大屏 monitor', '设备', 'B:屏幕:R 3 4 18 12.5', 'S:支架:M12 16.5v4M8 20.5h8');
def('headset', '客服', '耳机 支持 headset', '设备', 'S:头梁:M4.5 14v-2a7.5 7.5 0 0 1 15 0v2', 'B:左耳罩:R 3.5 13.5 4 6', 'B:右耳罩:R 16.5 13.5 4 6', 'S:话筒:M18.5 19.5c0 1.5-2 2-4.5 2');
def('truck', '配送', '货车 物流 运输 快递 truck', '设备', 'B:货厢:R 2.5 6 11.5 10.5', 'B:车头:P 14,9.5 18,9.5 21.5,13 21.5,16.5 14,16.5', 'H:后轮:C 7 17.5 2.1', 'H:前轮:C 17.3 17.5 2.1');
def('package', '包裹', '快递 箱子 库存 package', '设备', 'B:箱体:P 12,2.8 20.5,7.4 20.5,16.6 12,21.2 3.5,16.6 3.5,7.4', 'D:箱盖:L 3.8,7.6 12,12 20.2,7.6', 'D:棱线:M12 12v9');
def('rocket', '启动', '火箭 上线 发布 rocket', '设备', 'S:左翼:L 7,12 4,15.5 4,19.5 7,17', 'S:右翼:L 17,12 20,15.5 20,19.5 17,17', 'B:箭体:M12 2.5c3.5 2.3 5 5.5 5 9V17H7v-5.5c0-3.5 1.5-6.7 5-9z', 'D:舷窗:C 12 10 1.9', 'S:尾焰:M12 19.3v2.4');
def('coffee', '休息', '咖啡 茶歇 杯子 coffee', '设备', 'B:杯身:M5 9h11v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z', 'S:杯耳:M16 10.5h1.5a2.7 2.7 0 0 1 0 5.4H16', 'S:热气:M8.5 3.5V6M12.5 3.5V6');
def('leaf', '环保', '叶子 绿色 植物 leaf', '设备', 'B:叶片:M5 19C4 9 10 4 20 4c0 10-5 16-15 15z', 'D:叶脉:L 4.5,19.5 14,10');

const n2 = v => +v.toFixed(2);
function poly(pts, r, closed) {
  const n = pts.length, d = [];
  pts.forEach((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    if (!closed && (i === 0 || i === n - 1)) return d.push((i ? 'L' : 'M') + p[0] + ' ' + p[1]);
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), t = Math.min(r, la / 2, lb / 2);
    const s = [p[0] + (a[0] - p[0]) / la * t, p[1] + (a[1] - p[1]) / la * t], e = [p[0] + (b[0] - p[0]) / lb * t, p[1] + (b[1] - p[1]) / lb * t];
    d.push((i ? 'L' : 'M') + n2(s[0]) + ' ' + n2(s[1]) + (t > .05 ? `Q${p[0]} ${p[1]} ${n2(e[0])} ${n2(e[1])}` : ''));
  });
  return d.join('') + (closed ? 'Z' : '');
}
function shape(str, r) {
  const k = str[0]; if (k === 'M') return str;
  const a = str.slice(2).split(/[\s,]+/).map(Number);
  if (k === 'C') { const [x, y, q] = a; return `M${x - q} ${y}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`; }
  if (k === 'R') { const [x, y, w, h, f] = a; const q = Math.min(f && r ? f : r, w / 2, h / 2); return q < .05 ? `M${x} ${y}h${w}v${h}h${-w}z` : `M${n2(x + q)} ${y}h${n2(w - 2 * q)}a${q} ${q} 0 0 1 ${q} ${q}v${n2(h - 2 * q)}a${q} ${q} 0 0 1 ${-q} ${q}h${n2(2 * q - w)}a${q} ${q} 0 0 1 ${-q} ${-q}v${n2(2 * q - h)}a${q} ${q} 0 0 1 ${q} ${-q}z`; }
  let pts = [];
  if (k === 'T') for (let i = 0; i < 10; i++) { const q = i % 2 ? a[3] : a[2], g = Math.PI * i / 5 - Math.PI / 2; pts.push([n2(a[0] + q * Math.cos(g)), n2(a[1] + q * Math.sin(g))]); }
  else if (k === 'G') for (let i = 0; i < a[4]; i++) for (const [o, q] of [[-.3, a[2]], [.3, a[2]], [.46, a[3]], [1.54 - 1, a[3]]].slice(0, 4)) { const g = (i + o) * 2 * Math.PI / a[4] - Math.PI / 2; pts.push([n2(a[0] + q * Math.cos(g)), n2(a[1] + q * Math.sin(g))]); }
  else for (let i = 0; i < a.length; i += 2) pts.push([a[i], a[i + 1]]);
  return poly(pts, k === 'P' || k === 'L' ? r * .8 : Math.min(r * .5, 1), k !== 'L');
}
const BADGE = {
  plus: ['加号', 'M18 14.6v7M14.5 18.1h7'], minus: ['减号', 'M14.5 18.1h7'], check: ['对勾', 'M14.4 18.3l2.6 2.6 4.6-5.4'], x: ['叉号', 'M15.4 15.5l5.3 5.3M20.7 15.5l-5.3 5.3'],
  heart: ['爱心', 'M18 21.4s-3.7-2.1-3.7-4.5a2 2 0 0 1 3.7-1 2 2 0 0 1 3.7 1c0 2.4-3.7 4.5-3.7 4.5z', 1], star: ['星形', shape('T 18 18.3 4 1.8', 0), 1],
  clock: ['时钟', 'M14.2 18a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0-7.6 0zM18 16.2V18l1.3.8'], lock: ['小锁', 'M14.9 17.8h6.2v4h-6.2zM16.3 17.6v-1a1.7 1.7 0 0 1 3.4 0v1'], dot: ['红点', '', 2],
};
const PART_FALLBACK = { sub: 'star', w: 1.75, r: 2, st: 'line' };
let uid = 0;
/* 返回 24×24 画布内的 SVG 片段 */
function draw(p) {
  if (p.raw) return p.raw;
  p = { ...PART_FALLBACK, ...p };
  const D = DEF[p.sub] || DEF.star, id = 'g' + (++uid), o = p.o || {}, parts = D.parts.map((x, i) => ({ ...x, i, o: o[i] || {} })).filter(x => !x.o.h);
  const solid = p.st === 'solid', multi = p.st === 'multi', c = p.c || ['currentColor', 'currentColor'];
  const caps = r => r > 0 ? 'stroke-linecap="round" stroke-linejoin="round"' : 'stroke-linecap="butt" stroke-linejoin="miter"';
  let defs = '', acc = '';
  const mask = (body, n) => { defs += `<mask id="${id}${n}" maskUnits="userSpaceOnUse" x="-2" y="-2" width="28" height="28"><rect x="-2" y="-2" width="28" height="28" fill="#fff"/>${body}</mask>`; return `mask="url(#${id}${n})"`; };
  const holes = parts.filter(x => 'DE'.includes(x.k)).map(x => { const w = Math.max(1.3, (p.w + (x.o.w || 0)) * .9), r = Math.max(0, p.r + (x.o.r || 0)), d = shape(x.d, r); return x.k === 'E' ? `<path d="${d}" fill="#000"/>` : `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}" ${caps(r)}/>`; }).join('');
  const hm = solid && holes ? mask(holes, 'h') : '';
  parts.forEach((x, n) => {
    const w = Math.max(.75, p.w + (x.o.w || 0)), r = Math.max(0, p.r + (x.o.r || 0)), d = shape(x.d, r), st = x.o.st || p.st, a = caps(r);
    let t = x.o.dx || x.o.dy || x.o.s ? ` transform="translate(${x.o.dx || 0} ${x.o.dy || 0})"` : '';
    if (x.k === 'H') { acc = `<g ${mask(`<path d="${d}" fill="#000" stroke="#000" stroke-width="${w + 2}"/>`, 'c' + n)}>${acc}</g>`; }
    if ('BH'.includes(x.k)) {
      if (multi) acc += `<path d="${d}" fill="${c[0]}"${t}/>`;
      else if (st === 'solid') acc += `<path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="${w * .8}" ${a} ${hm}${t}/>`;
      else acc += (st === 'duo' ? `<path d="${d}" fill="currentColor" fill-opacity=".2"${t}/>` : '') + `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" ${a}${t}/>`;
    } else if (x.k === 'D') { if (multi) acc += `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" ${a}/>`; else if (!solid) acc += `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" ${a}${t}/>`; }
    else if (x.k === 'E') { if (multi) acc += `<path d="${d}" fill="#fff"/>`; else if (!solid) acc += `<path d="${d}" fill="currentColor"${t}/>`; }
    else if (x.k === 'S') acc += `<path d="${d}" fill="none" stroke="${multi ? c[1] : 'currentColor'}" stroke-width="${w}" ${a}${t}/>`;
    else acc += `<path d="${d}" fill="${multi ? c[1] : 'currentColor'}"${t}/>`;
  });
  if (p.frame) {
    const f = shape(p.frame === 'circle' ? 'C 12 12 9.5' : 'R 3 3 18 18', p.r), inner = `<g transform="translate(12 12) scale(.56) translate(-12 -12)">${acc}</g>`;
    acc = solid ? `<path d="${f}" fill="currentColor" ${mask(`<g color="#000">${inner}</g>`, 'f')}/>` : `<path d="${f}" fill="${p.st === 'duo' ? 'currentColor' : 'none'}" fill-opacity=".14" stroke="currentColor" stroke-width="${p.w}"/>` + inner;
  }
  const B = p.badge && BADGE[p.badge];
  if (B) {
    const bo = o.badge || {}, mvb = bo.dx || bo.dy ? ` transform="translate(${bo.dx || 0} ${bo.dy || 0})"` : '', w = Math.max(.9, p.w + ((o.badge || {}).w || 0)), rr = Math.max(0, p.r + ((o.badge || {}).r || 0));
    if (p.badge === 'dot') acc = `<g ${mask(`<circle cx="18.6" cy="5.4" r="4.6" fill="#000"${mvb}/>`, 'b')}>${acc}</g><circle cx="18.6" cy="5.4" r="3" fill="currentColor"${mvb}/>`;
    else {
      acc = `<g ${mask(`<circle cx="18" cy="18.1" r="5.7" fill="#000"${mvb}/>`, 'b')}>${acc}</g>`;
      const fill = B[2] || (o.badge || {}).st === 'solid';
      acc += `<path${mvb} d="${B[1]}" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${B[2] ? Math.min(w, 1) : w}" ${caps(rr)}/>`;
    }
  }
  const tf = [];
  if (p.s && p.s !== 1 || p.rot || p.fx) tf.push(`translate(12 12) rotate(${p.rot || 0}) scale(${(p.fx ? -1 : 1) * (p.s || 1)} ${p.s || 1}) translate(-12 -12)`);
  return (defs ? `<defs>${defs}</defs>` : '') + (tf.length ? `<g transform="${tf[0]}">${acc}</g>` : acc);
}
const T0 = { scale: 100, x: 0, y: 0, rot: 0, fx: false };
const tfm = t => !t || (t.scale === 100 && !t.x && !t.y && !t.rot && !t.fx) ? '' : `translate(${12 + t.x} ${12 + t.y}) rotate(${t.rot}) scale(${(t.fx ? -1 : 1) * t.scale / 100} ${t.scale / 100}) translate(-12 -12)`;
const drawT = (p, t) => { const m = tfm(t), s = draw(p); return m ? `<g transform="${m}">${s}</g>` : s; };
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = h * 33 ^ s.charCodeAt(i); return (h >>> 0).toString(36); };
const sigOf = (p, t) => hash(JSON.stringify([p, t && tfm(t)]));
const glyph = (p, size = 24, t, cls = '') => `<svg class="gl ${cls}" data-raw="${sigOf(p, t)}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${drawT(p, t)}</svg>`;
const svgFile = (p, t) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">${drawT(p, t)}</svg>\n`;
function partBoxes(p) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.style.cssText = 'position:fixed;left:-99px;width:24px;height:24px'; document.body.append(s);
  const out = (DEF[p.sub]?.parts || []).map((x, i) => { const e = document.createElementNS(NS, 'path'); e.setAttribute('d', shape(x.d, p.r || 0)); s.append(e); const b = e.getBBox(); return { key: i, label: x.label, k: x.k, b: [b.x, b.y, Math.max(b.width, .8), Math.max(b.height, .8)], hidden: (p.o || {})[i]?.h }; }).filter(x => !x.hidden);
  if (p.badge) out.push({ key: 'badge', label: BADGE[p.badge][0], k: 'badge', b: (([x, y, w, h], m) => [x + (m?.dx || 0), y + (m?.dy || 0), w, h])(p.badge === 'dot' ? [15.6, 2.4, 6, 6] : [14, 14, 8, 8], p.o?.badge) });
  s.remove(); return out;
}
