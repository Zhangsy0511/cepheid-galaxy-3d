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
        // Three.js 使用着色器选中标记，Plotly 回退路径使用点颜色。
        function selectionStats() {
          const plot = document.getElementById('view3d');
          if (plot.getSelectionStats) return plot.getSelectionStats();
          const colors = plot.data
            .filter(t => t.type === 'scatter3d' && t.customdata)
            .flatMap(t => t.marker.color);
          return {total: colors.length, lit: colors.filter(c => c === '#ffdb83').length,
            dim: colors.filter(c => c === '#29425d').length};
        }
        const {total, lit, dim} = selectionStats();

        document.getElementById('clearSel').click();

        setTimeout(function () {
          var t2 = document.getElementById('selInfo').textContent;
          const {lit: lit2, dim: dim2} = selectionStats();
          var out = document.createElement('div');
          out.id = 'testresult';
          const pass = lit === pts.length && lit + dim === total && lit2 === 0 && dim2 === 0 && t2 === '未选择';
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
