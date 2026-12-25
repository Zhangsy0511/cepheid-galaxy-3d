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
        // 拟合面排在星点之前，按图层类型定位参与联动的星点。
        function colors3d() {
          return document.getElementById('view3d').data
            .filter(t => t.type === 'scatter3d' && t.customdata)
            .flatMap(t => t.marker.color);
        }
        var c1 = colors3d();
        var lit = c1.filter(c => c === '#ffdb83').length;
        var dim = c1.filter(c => c === '#29425d').length;

        document.getElementById('clearSel').click();

        setTimeout(function () {
          var t2 = document.getElementById('selInfo').textContent;
          var c2 = colors3d();
          var dim2 = c2.filter(c => c === '#29425d').length;
          var out = document.createElement('div');
          out.id = 'testresult';
          const pass = lit === pts.length && lit + dim === c1.length && dim2 === 0 && t2 === '未选择';
          out.textContent = (pass ? 'PASS ' : 'FAIL ') + 'T1[' + t1 + '] lit=' + lit + ' dim=' + dim + ' || after-clear[' + t2 + '] dim=' + dim2;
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
