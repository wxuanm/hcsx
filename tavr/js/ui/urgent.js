// 紧急全屏提示（FR-ALERT-02、05 §3.1）。必须用户点"我知道了"关闭；不使用浏览器弹窗。
/**
 * @param {HTMLElement} root  #urgent 容器
 * @param {object[]} alerts   level 为 urgent 的预警
 * @param {() => void} onClose
 */
export function showUrgent(root, alerts, onClose) {
  const list = root.querySelector('#urgent-list');
  const ack = root.querySelector('#urgent-ack');
  list.replaceChildren(
    ...alerts.map((a) => {
      const li = document.createElement('li');
      li.textContent = a.message;
      return li;
    }),
  );
  root.hidden = false;
  ack.focus();
  const close = () => {
    root.hidden = true;
    ack.removeEventListener('click', close);
    onClose();
  };
  ack.addEventListener('click', close);
}
