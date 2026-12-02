// Shared My Account dialog for students and the instructor.
(() => {
    const {$,api,notice,openDialog}=platform;
    const dialog=$('accountDialog'),nameForm=$('accountNameForm'),passwordForm=$('accountPasswordForm');
    let busy=false, loaded=false;
    function controls(){for(const form of [nameForm,passwordForm])form.querySelector('button[type="submit"]').disabled=busy||!loaded;}
    $('account-link').addEventListener('click',async event=>{
        event.preventDefault();if(busy)return;
        loaded=false;busy=true;controls();notice('accountNotice','');
        $('accountName').value='';$('accountEmail').value='';$('accountRole').textContent='';passwordForm.reset();openDialog('accountDialog');
        try{const u=await api('/api/me');$('accountName').value=u.name;$('accountEmail').value=u.email;$('accountRole').textContent=u.role==='instructor'?'Instructor account':'Student account';loaded=true;}
        catch(e){notice('accountNotice',e.message,true);}
        finally{busy=false;controls();}
    });
    nameForm.addEventListener('submit',async event=>{
        event.preventDefault();if(busy||!loaded)return;busy=true;controls();
        try{const result=await api('/api/account/name','PUT',{name:$('accountName').value});$('accountName').value=result.name;$('dashboard-title').textContent=`Hi, ${result.name}!`;notice('accountNotice',result.message);}
        catch(e){notice('accountNotice',e.message,true);}finally{busy=false;controls();}
    });
    passwordForm.addEventListener('submit',async event=>{
        event.preventDefault();if(busy||!loaded)return;
        const currentPassword=$('accountCurrentPassword').value,newPassword=$('accountNewPassword').value;
        if(newPassword!==$('accountConfirmPassword').value){notice('accountNotice','New passwords do not match.',true);return;}
        if(new TextEncoder().encode(newPassword).length>72){notice('accountNotice','Password must not exceed 72 bytes.',true);return;}
        busy=true;controls();
        try{const result=await api('/api/account/password','PUT',{currentPassword,newPassword});passwordForm.reset();notice('accountNotice',result.message);window.location.replace('/login.html');}
        catch(e){notice('accountNotice',e.message,true);}finally{busy=false;controls();}
    });
    dialog.addEventListener('close',()=>{passwordForm.reset();});
})();
