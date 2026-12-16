/* 自检脚本：模拟副图刷选事件，验证联动（高亮 / 计数 / 清除）是否生效 */
window.addEventListener('load', function () {
  setTimeout(function () {
    try {
      var gd = document.getElementById('subTop');
      var pts = [];
      for (var i = 0; i < 120; i++) pts.push({ curveNumber: 0, pointNumber: i });
      gd.emit('plotly_selected', { points: pts });

      setTimeout(function () {
        var t1 = document.getElementById('selInfo').textContent;
        var c1 = document.getElementById('view3d').data[0].marker.color;
        var lit = c1.filter(function (c) { return /,0\.82\)/.test(c); }).length;
        var dim = c1.filter(function (c) { return /,0\.06\)/.test(c); }).length;

        document.getElementById('clearSel').click();

        setTimeout(function () {
          var t2 = document.getElementById('selInfo').textContent;
          var c2 = document.getElementById('view3d').data[0].marker.color;
          var dim2 = c2.filter(function (c) { return /,0\.06\)/.test(c); }).length;
          var out = document.createElement('div');
          out.id = 'testresult';
          out.textContent = 'T1[' + t1 + '] lit=' + lit + ' dim=' + dim + ' || after-clear[' + t2 + '] dim=' + dim2;
          document.body.appendChild(out);
        }, 700);
      }, 700);
    } catch (e) {
      var o = document.createElement('div');
      o.id = 'testresult';
      o.textContent = 'ERR ' + e.message;
      document.body.appendChild(o);
    }
  }, 1600);
});
